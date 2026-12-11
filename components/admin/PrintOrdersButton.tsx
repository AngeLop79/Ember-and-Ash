"use client";

import { Printer } from "lucide-react";

export default function PrintOrdersButton() {
  return (
    <button className="print-summary-button" onClick={() => window.print()}>
      <Printer size={16} />
      Stampa / Salva PDF
    </button>
  );
}
