"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import Button from "@/components/ui/Button";
import { downloadPassPdf } from "@/lib/download-pass-pdf";
import { TICKET_TYPES, formatPriceINR, requiresPayment } from "@/lib/ticket-pricing";

function loadRazorpayScript() {
  return new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && window.Razorpay) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load Razorpay")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Razorpay"));
    document.body.appendChild(script);
  });
}

function getDisplayPrice(ticketType, isWalkIn, ticketPrices) {
  if (isWalkIn) {
    return 0;
  }
  return ticketPrices[ticketType] ?? 0;
}

export default function EventBookingPanel({
  eventId,
  eventTitle,
  spotsLabel,
  isWalkIn,
  ticketPrices,
  requiresHold = false,
  reservationId = null,
  holdExpired = false,
  soldOut = false,
  onBooked,
  alreadyBooked = false,
}) {
  const { data: session, status } = useSession();
  const [ticketType, setTicketType] = useState("student");
  const [studentIdFile, setStudentIdFile] = useState(null);
  const [showLoginPrompt, setShowLoginPrompt] = useState(false);
  const [booked, setBooked] = useState(false);
  const [bookingResult, setBookingResult] = useState(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState("");
  const [downloadingPass, setDownloadingPass] = useState(false);

  const isLoading = status === "loading";
  const callbackUrl = encodeURIComponent(`/events/${eventId}`);
  const requiresStudentId = ticketType === "student" && !isWalkIn;

  const prices = useMemo(
    () => ({
      student: getDisplayPrice("student", isWalkIn, ticketPrices),
      "non-student": getDisplayPrice("non-student", isWalkIn, ticketPrices),
    }),
    [isWalkIn, ticketPrices]
  );

  const total = prices[ticketType];
  const selected = TICKET_TYPES[ticketType];
  const needsPayment = requiresPayment(total);

  async function downloadPass() {
    const pass = bookingResult?.pass;
    if (!pass) {
      setError("Pass is not available for this booking.");
      return;
    }

    setError("");
    setDownloadingPass(true);
    try {
      const details = [
        `Event: ${eventTitle}`,
        `Ticket: ${selected.label}`,
        `Pass ID: ${pass.id}`,
      ];
      if (pass.attendeeName || pass.attendeeEmail) {
        details.push(`Attendee: ${pass.attendeeName || pass.attendeeEmail}`);
      }

      await downloadPassPdf({
        heading: "CampusEvents Pass",
        details,
        qrImageUrl: pass.qrImageUrl,
        footerText: "Show this pass at event entry for verification",
        fileName: `${pass.id || "event-pass"}.pdf`,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not download pass. Please try again."
      );
    } finally {
      setDownloadingPass(false);
    }
  }

  async function completeFreeBooking(formData) {
    const res = await fetch("/api/bookings", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Booking failed.");
    }
    return data;
  }

  async function verifyPayment(response, formData) {
    const res = await fetch("/api/payments/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        razorpay_order_id: response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature: response.razorpay_signature,
        eventId: formData.get("eventId"),
        ticketType: formData.get("ticketType"),
        reservationId: formData.get("reservationId") || null,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.status !== "success") {
      throw new Error(data.error || "Payment verification failed.");
    }
    return data;
  }

  async function openRazorpayCheckout(orderData, formData) {
    await loadRazorpayScript();

    return new Promise((resolve, reject) => {
      let finished = false;

      function finish(err, data) {
        if (finished) {
          return;
        }
        finished = true;
        if (err) {
          reject(err);
        } else {
          resolve(data);
        }
      }

      const options = {
        key: orderData.keyId,
        currency: orderData.currency,
        name: "CampusEvents",
        description: `${selected.label} — ${eventTitle}`,
        order_id: orderData.orderId,
        prefill: {
          name: session?.user?.name ?? "",
          email: session?.user?.email ?? "",
        },
        theme: { color: "#1e3a5f" },
        // Razorpay: do not use async handler — verify in .then() after success
        handler(response) {
          setPaymentNotice("Payment received. Confirming booking…");
          verifyPayment(response, formData)
            .then((data) => finish(null, data))
            .catch((err) =>
              finish(
                err instanceof Error ? err : new Error("Payment verification failed.")
              )
            );
        },
        modal: {
          ondismiss() {
            if (!finished) {
              finish(new Error("Payment cancelled."));
            }
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on("payment.failed", (response) => {
        const reason =
          response?.error?.description ||
          response?.error?.reason ||
          "Payment failed. Use a Razorpay test card (see tips below) or try UPI test mode.";
        finish(new Error(reason));
      });
      rzp.open();
    });
  }

  async function handleBookSpot() {
    setError("");
    setPaymentNotice("");

    if (!session?.user) {
      setShowLoginPrompt(true);
      return;
    }

    if (requiresHold && (!reservationId || holdExpired)) {
      setError(
        holdExpired
          ? "Your spot hold expired. Refresh the page to reserve again."
          : "Waiting for spot reservation…"
      );
      return;
    }

    if (soldOut) {
      setError("This event is sold out.");
      return;
    }

    if (requiresStudentId && !studentIdFile) {
      setError("Please upload your student ID as a PDF.");
      return;
    }

    setShowLoginPrompt(false);
    setSubmitting(true);
    let bookingSucceeded = false;

    const formData = new FormData();
    formData.append("eventId", eventId);
    formData.append("ticketType", ticketType);
    if (reservationId) {
      formData.append("reservationId", reservationId);
    }
    if (requiresStudentId && studentIdFile) {
      formData.append("studentId", studentIdFile);
    }

    try {
      if (!needsPayment) {
        const data = await completeFreeBooking(formData);
        setBookingResult(data);
        setBooked(true);
        bookingSucceeded = true;
        setStudentIdFile(null);
        onBooked?.();
        return;
      }

      setPaymentNotice("Opening secure payment…");

      const orderRes = await fetch("/api/payments/create-order", {
        method: "POST",
        body: formData,
      });
      const orderData = await orderRes.json();

      if (!orderRes.ok) {
        setError(orderData.error || "Could not start payment.");
        return;
      }

      if (orderData.skipPayment) {
        const data = await completeFreeBooking(formData);
        setBookingResult(data);
        setBooked(true);
        bookingSucceeded = true;
        setStudentIdFile(null);
        onBooked?.();
        return;
      }

      const data = await openRazorpayCheckout(orderData, formData);
      setBookingResult(data);
      setBooked(true);
      bookingSucceeded = true;
      setStudentIdFile(null);
      onBooked?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong. Please try again.";
      if (message === "Payment cancelled.") {
        setPaymentNotice("Payment window closed. Your spot is still held — try again when ready.");
      } else {
        setError(message);
      }
    } finally {
      setSubmitting(false);
      if (!bookingSucceeded) {
        setPaymentNotice("");
      }
    }
  }

  function resetBooking() {
    setBooked(false);
    setBookingResult(null);
    setError("");
    setPaymentNotice("");
  }

  if (alreadyBooked) {
    return (
      <aside className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-lg)]">
        <div className="rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/10 px-4 py-5 text-center">
          <p className="font-display text-lg font-semibold text-[var(--text-primary)]">
            You&apos;re Registered
          </p>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            You have already booked a spot for <strong>{eventTitle}</strong>.
          </p>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            Each account is limited to one booking per event.
          </p>
        </div>
        <Button
          variant="primary"
          className="mt-6 w-full !rounded-xl text-center flex items-center justify-center"
          href="/dashboard"
        >
          Go to My Bookings
        </Button>
      </aside>
    );
  }

  if (booked) {
    return (
      <aside className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-lg)]">
        <div className="rounded-xl border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/10 px-4 py-5 text-center">
          <p className="font-display text-lg font-semibold text-[var(--text-primary)]">
            {needsPayment || (bookingResult?.price ?? 0) > 0 ? "Booking confirmed" : "Spot reserved"}
          </p>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {selected.label} ticket for <strong>{eventTitle}</strong>
            {bookingResult?.isWalkIn && " — walk-in registration (free for everyone)."}
          </p>
          <p className="mt-3 text-sm font-medium text-[var(--accent-gold)]">
            Total: {formatPriceINR(bookingResult?.price ?? total)}
          </p>
          {(bookingResult?.price ?? 0) > 0 && (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Payment received via Razorpay.
            </p>
          )}
          {bookingResult?.pass && !bookingResult?.isWalkIn && (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Your entry pass is ready. Download and keep it with you.
            </p>
          )}
          {ticketType === "student" && !bookingResult?.isWalkIn && (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Your student ID PDF was uploaded and saved with your booking.
            </p>
          )}
        </div>
        {bookingResult?.pass && !bookingResult?.isWalkIn && (
          <Button
            type="button"
            variant="primary"
            className="mt-4 w-full !rounded-xl"
            onClick={downloadPass}
            disabled={downloadingPass}
          >
            {downloadingPass ? "Preparing pass..." : "Download Pass (PDF)"}
          </Button>
        )}
        <Button
          variant="outline"
          className="mt-4 w-full !rounded-xl text-center flex items-center justify-center"
          href="/dashboard"
        >
          Go to My Bookings
        </Button>
      </aside>
    );
  }

  if (isWalkIn) {
    return (
      <aside className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-lg)]">
        <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">Walk-in event</h2>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">{spotsLabel}</p>
        <p className="mt-4 rounded-xl border border-[var(--accent-gold)]/30 bg-[var(--accent-gold)]/10 px-4 py-3 text-sm text-[var(--text-secondary)]">
          No online booking needed. Just arrive at the venue and register at the entry desk.
        </p>
        <Button type="button" variant="outline" className="mt-6 w-full !rounded-xl" disabled>
          Walk-in only (no booking required)
        </Button>
      </aside>
    );
  }

  return (
    <aside className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-lg)]">
      <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">Book a spot</h2>
      <p className="mt-1 text-sm text-[var(--text-muted)]">{spotsLabel}</p>

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-2 text-sm text-[var(--accent)]">
          {error}
        </p>
      )}

      {paymentNotice && !error && (
        <p className="mt-3 rounded-xl border border-[var(--accent-gold)]/30 bg-[var(--accent-gold)]/10 px-3 py-2 text-sm text-[var(--text-secondary)]">
          {paymentNotice}
        </p>
      )}

      {needsPayment && (
        <details className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
          <summary className="cursor-pointer font-medium text-[var(--text-primary)]">
            Razorpay test payment tips
          </summary>
          <ul className="mt-2 list-inside list-disc space-y-1">
            <li>
              Dashboard must be in <strong>Test mode</strong> and keys must start with{" "}
              <code className="text-[10px]">rzp_test_</code>.
            </li>
            <li>
              Prefer Indian test card: <code className="text-[10px]">5267 3181 8797 5449</code>{" "}
              (Mastercard) — expiry any future date, CVV any 3 digits.
            </li>
            <li>
              <code className="text-[10px]">4111 1111 1111 1111</code> often fails for INR; if you
              use it, enable international cards in Razorpay test settings.
            </li>
            <li>
              On the OTP screen, enter any <strong>4–10 digit</strong> OTP (e.g.{" "}
              <code className="text-[10px]">123456</code>) and submit — do not leave OTP blank.
            </li>
            <li>
              Or pay with <strong>Test UPI</strong> in the modal (e.g.{" "}
              <code className="text-[10px]">success@razorpay</code>).
            </li>
          </ul>
        </details>
      )}

      <fieldset className="mt-6 space-y-3">
        <legend className="sr-only">Ticket type</legend>
        {Object.values(TICKET_TYPES).map((type) => (
          <label
            key={type.id}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-all ${
              ticketType === type.id
                ? "border-[var(--accent-gold)] bg-[var(--bg-elevated)] ring-2 ring-[var(--accent-gold)]/20"
                : "border-[var(--border)] hover:border-[var(--border-strong)]"
            }`}
          >
            <input
              type="radio"
              name="ticketType"
              value={type.id}
              checked={ticketType === type.id}
              onChange={() => {
                setTicketType(type.id);
                setError("");
              }}
              className="mt-1 accent-[var(--accent)]"
              disabled={submitting}
            />
            <span className="flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">{type.label}</span>
                <span className="text-sm font-semibold text-[var(--accent-gold)]">
                  {formatPriceINR(prices[type.id])}
                </span>
              </span>
              <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
                {isWalkIn ? "No charge for this event" : type.description}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {requiresStudentId && (
        <div className="mt-5">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
              Student ID (PDF)
            </span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => {
                setStudentIdFile(e.target.files?.[0] ?? null);
                setError("");
              }}
              disabled={submitting}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2.5 text-sm text-[var(--text-secondary)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--accent)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
            />
          </label>
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">PDF only, max 5 MB. Required before payment.</p>
        </div>
      )}

      <div className="gold-line my-6" />

      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--text-secondary)]">Total</span>
        <span className="font-display text-xl font-semibold text-[var(--text-primary)]">
          {formatPriceINR(total)}
        </span>
      </div>

      {session?.user && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          Booking as {session.user.name || session.user.email}
        </p>
      )}

      <Button
        type="button"
        variant="primary"
        className="mt-6 w-full !rounded-xl py-3"
        onClick={handleBookSpot}
        disabled={isLoading || submitting || soldOut || (requiresHold && (!reservationId || holdExpired))}
      >
        {submitting
          ? needsPayment
            ? "Processing…"
            : "Booking…"
          : soldOut
            ? "Sold out"
            : requiresHold && holdExpired
              ? "Hold expired"
              : isLoading
                ? "Loading…"
                : needsPayment
                  ? "Pay & book"
                  : "Book spot"}
      </Button>

      {showLoginPrompt && (
        <div
          role="alertdialog"
          aria-labelledby="login-prompt-title"
          className="mt-4 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/5 p-4"
        >
          <p id="login-prompt-title" className="text-sm font-medium text-[var(--text-primary)]">
            Log in to book your spot
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Create an account or sign in to continue with your booking.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Button variant="primary" href={`/login?callbackUrl=${callbackUrl}`} className="flex-1 !rounded-xl">
              Log in
            </Button>
            <Button variant="outline" href={`/signup?callbackUrl=${callbackUrl}`} className="flex-1 !rounded-xl">
              Sign up
            </Button>
          </div>
          <button
            type="button"
            onClick={() => setShowLoginPrompt(false)}
            className="mt-3 w-full text-center text-xs text-[var(--text-muted)] hover:text-[var(--accent)]"
          >
            Cancel
          </button>
        </div>
      )}
    </aside>
  );
}

