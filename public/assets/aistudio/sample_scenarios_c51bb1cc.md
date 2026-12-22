# Demo run sheet

## Happy path — approved
- Company: Acme Industrial Supplies Pvt Ltd
- Contact: Demo User
- Email: demo@acme.example
- Country: India
- GSTIN: 29ABCDE1234F1Z5 (syntactic example only; fictional)
- PAN: ABCDE1234F
- Bank: Example Bank
- Account holder: Acme Industrial Supplies Pvt Ltd
- Account number: 123456789012
- IFSC: HDFC0001234
- Address: 10 Demo Road, Bengaluru
- Upload readable matching PDF/image files for the GST certificate, bank proof, and company registration certificate. The GST file should contain the GSTIN and PAN; the bank proof should contain the account holder, account number, and IFSC; the company certificate should contain the registered company name.
Expected: Approved / Low risk.

## Edge case 1 — missing documents
Repeat with one required document omitted.
Expected: Pending / Medium risk, missing-document finding and follow-up draft.

## Edge case 2 — bank account name mismatch
Use account holder name "Different Person" with the company above.
Expected: Rejected / High risk.

## Edge case 3 — duplicate tax identifier
Submit the same GSTIN twice.
Expected: second submission Pending / Medium risk due to duplicate tax ID.

## Edge case 4 — invalid tax identifier
Use an incorrectly formatted GSTIN.
Expected: Rejected / High risk.

Note: These are demo rule outcomes, not real-world verification. Image and scanned-PDF OCR requires the Tesseract application to be installed separately; unreadable files remain Pending for human review.
