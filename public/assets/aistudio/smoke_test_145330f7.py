"""Lightweight rule-engine smoke test (run: python smoke_test.py)."""

from vendorflow.validation import (
    gstin_checksum_valid,
    is_valid_email,
    is_valid_gstin,
    is_valid_ifsc,
    is_valid_pan,
    names_match,
    route_role,
)

assert is_valid_gstin("29ABCDE1234F1Z5")
assert not is_valid_gstin("INVALID")
assert not is_valid_gstin("29INVALID")
assert gstin_checksum_valid("27ASDFG5678H1Z2")
assert not gstin_checksum_valid("29INVALID")

assert is_valid_pan("ABCDE1234F")
assert not is_valid_pan("INVALID")

assert is_valid_ifsc("HDFC0001234")
assert not is_valid_ifsc("HDFC1001234")

assert is_valid_email("demo@acme.example")
assert not is_valid_email("not-an-email")

assert names_match("Acme Industrial Pvt Ltd", "Acme Industrial Private Limited")
assert names_match("M/s Bluepeak Components & Co", "Bluepeak Components")
assert not names_match("Cedar Components Pvt Ltd", "Mismatched Person")

assert route_role("Approved", "Low") == "Automated"
assert route_role("Pending", "Medium") == "Approver"
assert route_role("Rejected", "High") == "Approver"

print("VendorFlow validation smoke tests passed.")
