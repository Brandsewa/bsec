/** Rupees with Indian digit grouping. Standard PDF fonts have no rupee sign, so the document says "Rs.". */
export function pdfMoney(paise: number): string {
  const rupees = (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `Rs. ${rupees}`;
}

/** Amounts in a non-rupee currency, written with the ISO code (standard PDF fonts cover "USD 31.24" everywhere). */
export function pdfAmount(minor: number, currency: string): string {
  if (currency.toUpperCase() === "INR") return pdfMoney(minor);
  return `${currency.toUpperCase()} ${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
