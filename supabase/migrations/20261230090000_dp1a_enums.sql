-- DP1a (docs/specs/doctor-dp1-profile-details.md §10): enum value only. A new enum value cannot be used in the
-- transaction that adds it, so everything that uses it is in 20261230090100_dp1b and later.
alter type public.shop_file_purpose add value if not exists 'doctor_photo';
