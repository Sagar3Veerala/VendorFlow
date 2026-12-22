"""End-to-end automated verification for VendorFlow AI demo scenarios and core modules.

Run: python test_scenarios.py
"""

import sqlite3
import tempfile
import time
from io import BytesIO
from pathlib import Path

import pandas as pd

from vendorflow.auth import (
    check_login_lockout,
    consume_password_reset,
    create_invitation,
    create_password_reset,
    find_active_invitation_by_email,
    find_invitation,
    find_password_reset,
    format_actor,
    hash_token,
    password_digest,
    password_matches,
    record_login_attempt,
    resend_vendor_invitation,
    revoke_vendor_invitation,
)
from vendorflow.db import (
    add_vendor_comment,
    audit,
    db,
    delete_vendor_draft,
    load_vendor_comments,
    load_vendor_draft,
    save_vendor_draft,
    save_vendor_submission,
)
from vendorflow.documents import compare_documents, extract_identifiers, resolve_stored_document
from vendorflow.excel_utils import (
    excel_template,
    invitation_template,
    parse_excel_prefill,
    parse_invitation_workbook,
)
from vendorflow.validation import clean, names_match, route_role, validate

DEMO_DIR = Path(__file__).parent / "demo_documents"


class LocalUpload:
    """Minimal stand-in for Streamlit's UploadedFile."""

    def __init__(self, path):
        self._path = Path(path)
        self._bytes = self._path.read_bytes()
        self.name = self._path.name
        self.size = len(self._bytes)

    def getvalue(self):
        return self._bytes


def load_scenario_docs(folder_name):
    folder = DEMO_DIR / folder_name
    mapping = {
        "gst": "gst_registration_certificate.pdf",
        "bank": "bank_proof.pdf",
        "company": "company_registration_certificate.pdf",
    }
    uploads = {}
    for key, filename in mapping.items():
        candidate = folder / filename
        uploads[key] = LocalUpload(candidate) if candidate.exists() else None
    return uploads


def run_demo_scenarios(uploads_root):
    scenarios = [
        {
            "name": "01_approved_apex",
            "data": dict(
                company_name="Apex Industrial Supplies Pvt Ltd",
                contact_name="Rahul Sharma",
                email="rahul@apex.example",
                country="India",
                tax_id="29QWERT1234Y1Z5",
                pan="QWERT1234Y",
                bank_name="HDFC Bank",
                account_name="Apex Industrial Supplies Pvt Ltd",
                account_number="50100123456789",
                ifsc="HDFC0001234",
                address="24 Demo Industrial Layout, Bengaluru, Karnataka, 560001",
            ),
            "existing_tax_ids": set(),
            "expected": ("Approved", "Low", "Automated"),
        },
        {
            "name": "01b_approved_apex_retry",
            "data": dict(
                company_name="Apex Industrial Supplies Pvt Ltd",
                contact_name="Rahul Sharma",
                email="rahul@apex.example",
                country="India",
                tax_id="29MNBVC8765X1Z3",
                pan="MNBVC8765X",
                bank_name="HDFC Bank",
                account_name="Apex Industrial Supplies Pvt Ltd",
                account_number="50100123456789",
                ifsc="HDFC0001234",
                address="24 Demo Industrial Layout, Bengaluru, Karnataka, 560001",
            ),
            "existing_tax_ids": {"29QWERT1234Y1Z5"},
            "expected": ("Approved", "Low", "Automated"),
        },
        {
            "name": "02_pending_missing_document",
            "data": dict(
                company_name="Bluepeak Components Pvt Ltd",
                contact_name="Asha Menon",
                email="asha@bluepeak.example",
                country="India",
                tax_id="27ASDFG5678H1Z2",
                pan="ASDFG5678H",
                bank_name="State Bank of India",
                account_name="Bluepeak Components Pvt Ltd",
                account_number="60012345678901",
                ifsc="SBIN0001234",
                address="18 Demo Park, Pune, Maharashtra, 411001",
            ),
            "existing_tax_ids": set(),
            "expected": ("Pending", "Medium", "Approver"),
            "expect_finding": "Missing Company registration certificate",
        },
        {
            "name": "03_rejected_bank_name_mismatch",
            "data": dict(
                company_name="Cedar Components Pvt Ltd",
                contact_name="Karan Mehta",
                email="karan@cedar.example",
                country="India",
                tax_id="24ZXCVB4321N1Z9",
                pan="ZXCVB4321N",
                bank_name="ICICI Bank",
                account_name="Mismatched Person",
                account_number="72004567890123",
                ifsc="ICIC0000456",
                address="7 Demo Estate, Ahmedabad, Gujarat, 380001",
            ),
            "existing_tax_ids": set(),
            "expected": ("Rejected", "High", "Approver"),
            "expect_finding": "Bank account name mismatch",
        },
        {
            "name": "04_pending_duplicate_tax_id",
            "data": dict(
                company_name="Northstar Industrial Supplies Pvt Ltd",
                contact_name="Priya Rao",
                email="priya@northstar.example",
                country="India",
                tax_id="29QWERT1234Y1Z5",
                pan="QWERT1234Y",
                bank_name="Axis Bank",
                account_name="Northstar Industrial Supplies Pvt Ltd",
                account_number="88001234567890",
                ifsc="UTIB0001234",
                address="12 Demo Trade Centre, Chennai, Tamil Nadu, 600001",
            ),
            "existing_tax_ids": {clean("29QWERT1234Y1Z5")},
            "expected": ("Pending", "Medium", "Approver"),
            "expect_finding": "Duplicate tax ID",
        },
        {
            "name": "05_rejected_invalid_gstin",
            "data": dict(
                company_name="Delta Fabrication Pvt Ltd",
                contact_name="Dev Shah",
                email="dev@delta.example",
                country="India",
                tax_id="29INVALID",
                pan="NOPQR2468S",
                bank_name="HDFC Bank",
                account_name="Delta Fabrication Pvt Ltd",
                account_number="99001234567890",
                ifsc="HDFC0007890",
                address="9 Demo Works, Jaipur, Rajasthan, 302001",
            ),
            "existing_tax_ids": set(),
            "expected": ("Rejected", "High", "Approver"),
            "expect_finding": "GSTIN format",
        },
        {
            "name": "06_pending_document_mismatch",
            "data": dict(
                company_name="Orchid Systems Pvt Ltd",
                contact_name="Maya Iyer",
                email="maya@orchid.example",
                country="India",
                tax_id="33TUVWX2468Y1Z4",
                pan="TUVWX2468Y",
                bank_name="HDFC Bank",
                account_name="Orchid Systems Pvt Ltd",
                account_number="73001234567890",
                ifsc="HDFC0005678",
                address="5 Demo Plaza, Hyderabad, Telangana, 500001",
            ),
            "existing_tax_ids": set(),
            "expected": ("Pending", "Medium", "Approver"),
            "expect_finding": "GST registration certificate: GSTIN differs",
        },
    ]

    for scenario in scenarios:
        uploads = load_scenario_docs(scenario["name"])
        doc_findings, metadata = compare_documents(
            scenario["data"],
            uploads,
            scenario["name"],
            uploads_dir=uploads_root,
        )
        status, risk, findings, reason = validate(
            scenario["data"], scenario["existing_tax_ids"], doc_findings
        )
        route = route_role(status, risk)
        assert (status, risk, route) == scenario["expected"], (
            f"{scenario['name']}: expected {scenario['expected']}, got {(status, risk, route)} "
            f"(reason={reason}, findings={findings})"
        )
        expected_finding = scenario.get("expect_finding")
        if expected_finding:
            finding_names = {item[0] for item in findings}
            assert expected_finding in finding_names, (
                f"{scenario['name']}: missing expected finding {expected_finding!r} in {finding_names}"
            )
        assert all(doc.get("stored_as") for doc in metadata)
        print(f"  [PASS] {scenario['name']} -> {status} / {risk} / {route}")


def test_db_migration_and_update_timestamps(tmp_dir):
    # Simulate an older database without updated_at on vendors.
    legacy_db = tmp_dir / "legacy.db"
    raw = sqlite3.connect(legacy_db)
    raw.execute(
        """CREATE TABLE vendors (
               id TEXT PRIMARY KEY, created_at TEXT, company_name TEXT, contact_name TEXT,
               email TEXT, country TEXT, tax_id TEXT, pan TEXT, bank_name TEXT,
               account_name TEXT, account_number TEXT, ifsc TEXT, address TEXT,
               documents TEXT, status TEXT, risk TEXT, findings TEXT, decision_reason TEXT,
               reviewer TEXT, review_note TEXT
           )"""
    )
    raw.commit()
    raw.close()

    con = db(legacy_db)
    columns = {row[1] for row in con.execute("PRAGMA table_info(vendors)").fetchall()}
    assert "updated_at" in columns, "updated_at migration failed"

    sample = dict(
        company_name="Test Co", contact_name="Alice", email="alice@test.example",
        country="India", tax_id="29ABCDE1234F1Z5", pan="ABCDE1234F",
        bank_name="HDFC", account_name="Test Co", account_number="1234567890",
        ifsc="HDFC0001234", address="1 Test St",
    )
    created = save_vendor_submission(
        con, "VEN-TEST0001", False, sample, [], "Pending", "Medium", [], "Initial", "Approver"
    )
    row_before = con.execute("SELECT created_at, updated_at FROM vendors WHERE id='VEN-TEST0001'").fetchone()
    assert row_before["created_at"] == created
    assert row_before["updated_at"] is None

    time.sleep(1.05)
    updated = save_vendor_submission(
        con, "VEN-TEST0001", True, sample, [], "Approved", "Low", [], "Passed", "Automated"
    )
    row_after = con.execute("SELECT created_at, updated_at, status FROM vendors WHERE id='VEN-TEST0001'").fetchone()
    assert row_after["created_at"] == created, "created_at should be preserved on resubmission"
    assert row_after["updated_at"] == updated and row_after["updated_at"] != created
    assert row_after["status"] == "Approved"
    audit(con, "VEN-TEST0001", "admin@test.example (Admin)", "Test event", "OK")
    con.close()
    print("  [PASS] DB migration and created_at/updated_at preservation")


def test_auth_and_security(tmp_dir):
    salt, digest = password_digest("correct-horse-battery-staple")
    assert password_matches("correct-horse-battery-staple", salt, digest)
    assert not password_matches("wrong-password", salt, digest)
    assert len(hash_token("token-123")) == 64
    assert format_actor({"email": "a@b.com", "role": "Admin"}) == "a@b.com (Admin)"

    safe_root = tmp_dir / "uploads"
    safe_root.mkdir()
    assert resolve_stored_document("../../etc/passwd", uploads_dir=safe_root) is None
    assert resolve_stored_document("VEN-1/file.pdf", uploads_dir=safe_root) == (safe_root / "VEN-1" / "file.pdf").resolve()
    print("  [PASS] Auth hashing, actor formatting, and path traversal guard")


def test_excel_round_trips():
    inv_bytes = invitation_template()
    inv_frame = pd.read_excel(BytesIO(inv_bytes), sheet_name=0)
    assert list(inv_frame.columns) == ["Vendor Company Name", "Vendor Contact Name", "Vendor Email"]
    filled_inv = BytesIO()
    pd.DataFrame([
        ["Acme Pvt Ltd", "Jane Doe", "jane@acme.example"],
        ["Beta Pvt Ltd", "John Roe", "john@beta.example"],
    ], columns=inv_frame.columns).to_excel(filled_inv, index=False)
    filled_inv.seek(0)
    parsed_invites = parse_invitation_workbook(filled_inv)
    assert len(parsed_invites) == 2

    reg_bytes = excel_template()
    reg_frame = pd.read_excel(BytesIO(reg_bytes), sheet_name=0)
    filled_reg = BytesIO()
    pd.DataFrame([[
        "Acme Pvt Ltd", "Jane Doe", "India", "29ABCDE1234F1Z5", "ABCDE1234F",
        "HDFC", "Acme Pvt Ltd", "1234567890", "HDFC0001234", "10 Demo Rd",
    ]], columns=reg_frame.columns).to_excel(filled_reg, index=False)
    filled_reg.seek(0)
    prefill = parse_excel_prefill(filled_reg)
    assert prefill["company_name"] == "Acme Pvt Ltd"
    assert prefill["tax_id"] == "29ABCDE1234F1Z5"
    print("  [PASS] Excel invitation and registration prefill round-trips")


def test_new_gap_fixes(tmp_dir):
    # 1. PAN <-> GSTIN mismatch & legal suffix normalization
    mismatch = dict(
        company_name="Acme Pvt Ltd", contact_name="Alice", email="alice@acme.example",
        country="India", tax_id="29QWERT1234Y1Z5", pan="ABCDE1234F",
        bank_name="HDFC", account_name="Acme Private Limited",
        account_number="123456789012", ifsc="HDFC0001234", address="1 Demo Rd",
    )
    status, risk, findings, _ = validate(mismatch, set(), [])
    assert status == "Rejected" and risk == "High"
    assert "GSTIN/PAN mismatch" in {f[0] for f in findings}
    assert "Bank account name mismatch" not in {f[0] for f in findings}
    assert names_match("Acme Pvt Ltd", "Acme Private Limited")

    # 2. Strict GSTIN checksum toggle
    status_strict, _, findings_strict, _ = validate(
        dict(mismatch, pan="QWERT1234Y"), set(), [], strict_checksum=True
    )
    assert status_strict == "Pending"
    assert "GSTIN check digit" in {f[0] for f in findings_strict}

    # 3. Login lockout, password reset, invite resend/revoke, drafts, and internal comments
    test_db = db(tmp_dir / "gaps.db")
    try:
        for _ in range(5):
            record_login_attempt(test_db, "internal", "locked@example.com", False)
        assert check_login_lockout(test_db, "internal", "locked@example.com") > 0
        record_login_attempt(test_db, "internal", "locked@example.com", True)
        assert check_login_lockout(test_db, "internal", "locked@example.com") == 0

        salt, digest = password_digest("old-password-12345")
        test_db.execute(
            """INSERT INTO internal_users (id,name,email,role,status,password_salt,password_hash,created_at)
               VALUES('USR-RESET1','Test','reset@example.com','Approver','Active',?,?, '2026-12-22T00:00:00')""",
            (salt, digest),
        )
        test_db.commit()
        reset_info = create_password_reset(test_db, "USR-RESET1", "admin@example.com (Admin)")
        raw_reset = reset_info["url"].split("reset_password=")[1]
        assert find_password_reset(test_db, raw_reset) is not None
        consume_password_reset(test_db, "USR-RESET1", "new-password-98765", "reset@example.com")
        assert find_password_reset(test_db, raw_reset) is None
        updated_user = test_db.execute("SELECT password_salt, password_hash FROM internal_users WHERE id='USR-RESET1'").fetchone()
        assert password_matches("new-password-98765", updated_user["password_salt"], updated_user["password_hash"])

        inv = create_invitation(test_db, "Demo Co", "Bob", "bob@demo.example", "admin@example.com (Admin)")
        assert find_active_invitation_by_email(test_db, "bob@demo.example") is not None
        old_token = inv["link"].split("invite=")[1]
        assert find_invitation(test_db, old_token) is not None
        resent = resend_vendor_invitation(test_db, inv["id"], "admin@example.com (Admin)")
        new_token = resent["link"].split("invite=")[1]
        assert find_invitation(test_db, old_token) is None
        assert find_invitation(test_db, new_token) is not None
        assert revoke_vendor_invitation(test_db, inv["id"], "admin@example.com (Admin)") is True
        assert find_invitation(test_db, new_token) is None
        assert find_active_invitation_by_email(test_db, "bob@demo.example") is None

        # Drafts & comments
        save_vendor_draft(test_db, inv["id"], {"company_name": "Draft Co", "tax_id": "29ABCDE1234F1Z5"})
        loaded_draft, ts = load_vendor_draft(test_db, inv["id"])
        assert loaded_draft["company_name"] == "Draft Co" and ts
        delete_vendor_draft(test_db, inv["id"])
        assert load_vendor_draft(test_db, inv["id"]) == (None, None)

        add_vendor_comment(test_db, "VEN-1", "approver@example.com (Approver)", "Verified call with vendor.")
        comments = load_vendor_comments(test_db, "VEN-1")
        assert len(comments) == 1 and "Verified call" in comments[0]["body"]
    finally:
        test_db.close()

    # 4. Extraction confidence hints & synonym labels
    ids = extract_identifiers("Trade Name: Example Co\nBeneficiary Name: Example Co\nGSTIN: 29QWERT1234Y1Z5", source_note="Text extracted from PDF")
    assert ids["company_name"] == "Example Co"
    assert ids["account_name"] == "Example Co"
    assert ids["confidence"]["gstin"] == "high"
    print("  [PASS] Gap fixes: PAN/GSTIN, fuzzy name, checksum, lockout, reset, invite lifecycle, drafts, comments, OCR confidence")


def main():
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        uploads_root = tmp_dir / "scenario_uploads"
        print("Running demo PDF scenarios...")
        run_demo_scenarios(uploads_root)
        print("Running core module checks...")
        test_db_migration_and_update_timestamps(tmp_dir)
        test_auth_and_security(tmp_dir)
        test_excel_round_trips()
        test_new_gap_fixes(tmp_dir)
    print("All VendorFlow AI scenario tests passed.")


if __name__ == "__main__":
    main()
