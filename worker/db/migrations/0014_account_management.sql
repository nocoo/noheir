ALTER TABLE account_classifications ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE account_classifications ADD COLUMN include_in_net_worth INTEGER NOT NULL DEFAULT 1;
ALTER TABLE account_classifications ADD COLUMN is_unit_mirrored INTEGER NOT NULL DEFAULT 0;
ALTER TABLE account_classifications ADD COLUMN note TEXT;
