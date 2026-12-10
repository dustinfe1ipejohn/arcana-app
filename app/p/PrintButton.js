'use client';

// "Download PDF": the browser's print dialog, where the client picks Save as PDF. The page prints as a light paper sheet.
export default function PrintButton({ label = 'Download PDF', className = 'pbtn' }) {
  return <button type="button" className={className} onClick={() => window.print()}>{label}</button>;
}
