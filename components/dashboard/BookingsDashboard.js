"use client";

import Link from "next/link";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { downloadPassPdf } from "@/lib/download-pass-pdf";

function formatDate(dateValue) {
  if (!dateValue) {
    return "Unknown date";
  }
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatPrice(price) {
  if (!price || price <= 0) {
    return "Free";
  }
  return `₹${price.toLocaleString("en-IN")}`;
}

export default function BookingsDashboard({ bookings }) {
  const [error, setError] = useState("");
  const [activePassId, setActivePassId] = useState(null);

  async function handleDownloadPass(booking) {
    if (!booking.pass?.id || !booking.pass?.qrImageUrl) {
      setError("Pass not available for this booking.");
      return;
    }

    setError("");
    setActivePassId(booking.pass.id);

    try {
      const details = [
        `Event: ${booking.eventTitle}`,
        `Ticket: ${booking.ticketTypeLabel}`,
        `Pass ID: ${booking.pass.id}`,
        `Booked on: ${formatDate(booking.createdAt)}`,
      ];
      if (booking.userName || booking.userEmail) {
        details.push(`Attendee: ${booking.userName || booking.userEmail}`);
      }

      await downloadPassPdf({
        heading: "CampusEvents Entry Pass",
        details,
        qrImageUrl: booking.pass.qrImageUrl,
        footerText: "Show this QR pass at entry for verification",
        fileName: `${booking.pass.id}.pdf`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download pass.");
    } finally {
      setActivePassId(null);
    }
  }

  if (!bookings.length) {
    return (
      <section className="mx-auto max-w-5xl px-5 py-10 lg:px-8">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-8 text-center shadow-[var(--shadow-lg)]">
          <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            My bookings
          </h1>
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            You have no bookings yet. Explore events and reserve your spot.
          </p>
          <Button href="/#events" className="mt-6">
            Browse events
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-5 py-10 lg:px-8">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-semibold text-[var(--text-primary)]">
          My bookings
        </h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          View all your previous bookings and download event passes.
        </p>
        {error && (
          <p className="mt-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-2 text-sm text-[var(--accent)]">
            {error}
          </p>
        )}
      </header>

      <div className="space-y-4">
        {bookings.map((booking) => (
          <article
            key={booking.id}
            className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow-lg)]"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
                  {booking.eventTitle}
                </h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Booked on {formatDate(booking.createdAt)}
                </p>
              </div>
              {booking.eventId && (
                <Link
                  href={`/events/${booking.eventId}`}
                  className="text-sm font-medium text-[var(--accent)] hover:underline"
                >
                  View event
                </Link>
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">Ticket:</span>{" "}
                {booking.ticketTypeLabel}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">Amount:</span>{" "}
                {formatPrice(booking.price)}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">Status:</span>{" "}
                {booking.status}
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">Payment:</span>{" "}
                {booking.paymentStatus}
              </p>
            </div>

            {booking.pass?.id ? (
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <span className="text-xs text-[var(--text-muted)]">
                  Pass ID: {booking.pass.id}
                </span>
                <Button
                  type="button"
                  className="!rounded-xl"
                  onClick={() => handleDownloadPass(booking)}
                  disabled={activePassId === booking.pass.id}
                >
                  {activePassId === booking.pass.id
                    ? "Preparing..."
                    : "Download Pass (PDF)"}
                </Button>
              </div>
            ) : (
              <p className="mt-4 text-xs text-[var(--text-muted)]">
                Pass not available for this booking.
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
