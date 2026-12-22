# VendorFlow AI

A runnable vendor onboarding workflow MVP built with Streamlit and SQLite.

## Run locally
1. Install Python 3.9+ (3.10+ recommended for deployment).
2. Open a terminal in this folder.
3. Run:
   ```bash
   python -m venv .venv
   # Windows: .venv\Scripts\activate
   # macOS/Linux: source .venv/bin/activate
   pip install -r requirements.txt
   streamlit run app.py
   ```
4. Open the local URL printed by Streamlit (usually http://localhost:8501).

### Run automated tests
```bash
python smoke_test.py
python test_scenarios.py
```
`test_scenarios.py` runs all synthetic PDF fixtures in `demo_documents/`, verifies the idempotent `updated_at` database migration and `created_at` preservation on resubmissions, checks PBKDF2 auth/token hashing and document path guards, and tests Excel template round-trips in an isolated temporary directory without modifying your local `vendorflow.db`.

## Project structure
- `app.py` — Streamlit entrypoint and page views.
- `vendorflow/db.py` — SQLite schema, idempotent migrations, and audit helpers.
- `vendorflow/auth.py` — Salted PBKDF2 password hashing, SHA-256 invitation tokens, and email notifications.
- `vendorflow/config.py` — Environment / Streamlit secrets configuration and SMTP delivery.
- `vendorflow/validation.py` — Deterministic India format checks (GSTIN/PAN/IFSC), mismatch/duplicate rules, and risk routing.
- `vendorflow/documents.py` — PDF text extraction (`pypdf`), local Tesseract OCR (`pypdfium2` + `pytesseract`), identifier parsing, cross-checks, and safe download path resolution.
- `vendorflow/excel_utils.py` — Excel templates and parsers for bulk vendor invitations and single-vendor registration prefill.
- `vendorflow/ui.py` & `vendorflow/styles.py` — Reusable navigation, KPI cards, tables, and theme CSS.
- `demo_documents/` — Synthetic PDF test scenarios and generator script.
- `smoke_test.py` & `test_scenarios.py` — Fast validation and end-to-end scenario tests.

### Internal users, invitations, and email
The internal workspace has two roles: **Admin** manages employees and vendors; **Approver** reviews pending submissions, accesses all records and history, posts internal comments, makes decisions (with saved reviewer notes, `decided_by`, and `decided_at`), and requests vendor updates. Admins add users, assign either role, send one-time activation links, and issue 24-hour password reset links. Sign-in is protected by SQLite-backed rate limiting (5 failed attempts in 15 minutes → 5-minute cooldown).

For a local PowerShell session, bootstrap the first Admin before `streamlit run app.py`:
```powershell
$env:VENDORFLOW_BOOTSTRAP_ADMIN_EMAIL = "admin@example.com"
$env:VENDORFLOW_BOOTSTRAP_ADMIN_PASSWORD = "choose-a-long-password"
```
VendorFlow creates this initial account only when the internal user table is empty. You can alternatively copy `.streamlit/secrets.toml.example` to `.streamlit/secrets.toml` (never commit real credentials). Passwords are stored as salted PBKDF2-SHA256 hashes.

Admin can invite vendors individually or upload the Excel template from **Invite vendor** (with duplicate-email detection and skip option), manage active invitations (**Resend** / **Revoke**), or share the reusable `/?vendor=1` self-registration link. Unique invitation links expire after seven days and tokens are stored hashed in SQLite. If SMTP is not configured, the app displays links for manual delivery.

Optional environment flag: set `VENDORFLOW_STRICT_GSTIN_CHECKSUM=1` to enforce the Indian GSTIN mod-36 check digit (off by default so fictional demo fixtures still pass).

To enable email delivery, set `VENDORFLOW_SMTP_HOST`, `VENDORFLOW_SMTP_PORT` (587 for STARTTLS or 465 for SSL), `VENDORFLOW_SMTP_FROM`, and when required `VENDORFLOW_SMTP_USER` / `VENDORFLOW_SMTP_PASSWORD`. Set `VENDORFLOW_APP_URL` to the reachable app base URL.

### Document readability
The registration form accepts PDF, PNG, and JPG files (up to 10 MB each) for the GST registration certificate, bank proof, and company registration certificate. Text-based PDFs are read with `pypdf`; images and scanned PDFs use local Tesseract OCR through `pytesseract` and `pypdfium2`.

OCR requires the separate Tesseract application in addition to the Python packages (`packages.txt` installs `tesseract-ocr` on Streamlit Community Cloud). On Windows, VendorFlow detects `C:\Program Files\Tesseract-OCR\tesseract.exe`; if installed elsewhere, add its folder to PATH. Without Tesseract, text PDFs still work and unreadable scanned files are routed to Pending for review.

### Vendor form and update requests
Each invitation opens a vendor-only form without internal navigation. Vendors can use **Excel import** or **AI document extraction** to prefill fields, then review values and attach the required documents before submitting.

Vendors see their own status, next step, submitted details, and document filenames. Admins and Approvers can request additional information from Pending or Rejected records; when resubmitted, the original `created_at` is preserved, `updated_at` is recorded, and the submission returns to the review queue.

## Demo & deployment checklist
1. Run `python smoke_test.py` and `python test_scenarios.py` to confirm all 7 synthetic PDF scenarios and core checks pass.
2. On Streamlit Community Cloud, point the app entrypoint to `app.py`, keep `packages.txt` (`tesseract-ocr`), and configure `.streamlit/secrets.toml` values in the dashboard using `.streamlit/secrets.toml.example` as a guide.
3. Walk through:
   - Admin **Overview** dashboard (KPIs, aligned donut chart, recent activity)
   - **Vendor records** (search, filters, CSV export, detail tabs with reviewer note & timestamps)
   - **Approver** Pending queue → Approve/Reject with note or Request update
   - **Audit trail** (filterable by action/search, CSV export, consistent `email (role)` actors)
   - **Vendor portal** (`/?vendor=1` or invite link) with Excel prefill / OCR extraction

## Important
This is an interview/demo MVP. OCR and text matching can make mistakes and do not establish document authenticity. It does not connect to real banking, tax, sanctions, or government registry services. Use fictional data only.
