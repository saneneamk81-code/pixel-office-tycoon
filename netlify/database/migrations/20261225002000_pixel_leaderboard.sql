-- Additive migration: existing account records and saves are unchanged.
CREATE TABLE pixel_leaderboard_daily (
  username_key TEXT NOT NULL REFERENCES pixel_accounts(username_key) ON DELETE CASCADE,
  score_day DATE NOT NULL,
  earned NUMERIC(24,6) NOT NULL CHECK (earned >= 0),
  PRIMARY KEY (username_key, score_day)
);
CREATE INDEX pixel_leaderboard_daily_period ON pixel_leaderboard_daily(score_day, username_key);

-- Match the hard-mode net income formula in public/index.html. This is a
-- plausibility ceiling for reported earnings, not a server-authoritative game simulation.
CREATE FUNCTION pixel_leaderboard_income(p JSONB) RETURNS NUMERIC
LANGUAGE SQL IMMUTABLE STRICT AS $$
  SELECT COALESCE(SUM(
    (ARRAY[1,2,4,8,15,27,50,90,160,285,500,850,1500]::NUMERIC[])[ord::int] *
    (ARRAY[0.75,1.7,3.9,8.3,18]::NUMERIC[])[(room->>'level')::int] *
    (room->>'employees')::numeric /
    (ARRAY[1,1,2,3,4]::NUMERIC[])[(room->>'level')::int] *
    (1 + (room->>'computer')::numeric*0.12 + (room->>'desk')::numeric*0.09 + (room->>'decor')::numeric*0.10) *
    (1 - (0.12 + 0.02*((room->>'employees')::numeric-1) + 0.025*((room->>'level')::numeric-1)))
  ),0)
  FROM jsonb_array_elements(p->'rooms') WITH ORDINALITY AS x(room,ord)
  WHERE room->>'unlocked' = 'true';
$$;
