function loadQrAsPngDataUrl(qrImageUrl) {
  return new Promise((resolve, reject) => {
    const qr = new Image();
    qr.crossOrigin = "anonymous";
    qr.onload = () => {
      const qrCanvas = document.createElement("canvas");
      qrCanvas.width = qr.naturalWidth || 512;
      qrCanvas.height = qr.naturalHeight || 512;
      const ctx = qrCanvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Could not prepare QR code."));
        return;
      }
      ctx.drawImage(qr, 0, 0, qrCanvas.width, qrCanvas.height);
      resolve(qrCanvas.toDataURL("image/png"));
    };
    qr.onerror = () => reject(new Error("Could not load QR code."));
    qr.src = qrImageUrl;
  });
}

/**
 * Generates and downloads an event entry pass PDF containing pass details and a QR code.
 */
export async function downloadPassPdf({
  heading = "CampusEvents Entry Pass",
  details = [],
  qrImageUrl,
  footerText = "Show this QR pass at entry for verification",
  fileName = "event-pass.pdf",
}) {
  if (!qrImageUrl) {
    throw new Error("Pass QR code is not available.");
  }

  const [{ jsPDF }, qrDataUrl] = await Promise.all([
    import("jspdf"),
    loadQrAsPngDataUrl(qrImageUrl),
  ]);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 20;
  const maxTextWidth = pageWidth - marginX * 2;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  doc.setTextColor(248, 250, 252);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  doc.text(heading, marginX, 30);

  doc.setTextColor(203, 213, 225);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(13);

  let cursorY = 48;
  for (const line of details.filter(Boolean)) {
    const wrapped = doc.splitTextToSize(line, maxTextWidth);
    doc.text(wrapped, marginX, cursorY);
    cursorY += wrapped.length * 6.5 + 3.5;
  }

  const qrSize = 110;
  const qrPadding = 6;
  const qrX = (pageWidth - qrSize) / 2;
  const qrY = Math.max(cursorY + 12, 108);

  doc.setFillColor(255, 255, 255);
  doc.rect(
    qrX - qrPadding,
    qrY - qrPadding,
    qrSize + qrPadding * 2,
    qrSize + qrPadding * 2,
    "F"
  );
  doc.addImage(qrDataUrl, "PNG", qrX, qrY, qrSize, qrSize);

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(11);
  doc.text(footerText, pageWidth / 2, qrY + qrSize + 18, { align: "center" });

  doc.save(fileName.endsWith(".pdf") ? fileName : `${fileName}.pdf`);
}
