-- P8: admin-issued PINs are temporary; the person must choose their own at first login.
ALTER TABLE users ADD COLUMN must_change_pin INTEGER NOT NULL DEFAULT 0 CHECK (must_change_pin IN (0, 1));
