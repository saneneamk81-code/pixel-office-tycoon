export function postgresRepo(db){
  const sql=db.sql;
  return {
    async attempt(key,bucket){
      const [r]=await sql`INSERT INTO pixel_auth_limits(key,bucket,attempts) VALUES(${key},${bucket},1)
       ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN pixel_auth_limits.bucket=EXCLUDED.bucket THEN pixel_auth_limits.attempts+1 ELSE 1 END,bucket=EXCLUDED.bucket
       RETURNING attempts`;return r.attempts;
    },
    async pruneAttempts(old){await sql`DELETE FROM pixel_auth_limits WHERE bucket < ${old}`;},
    async create(key,name,password,s){
      const [r]=await sql`INSERT INTO pixel_accounts(username_key,display_name,password_hash,session_hash,session_tag,session_expires_at)
       VALUES(${key},${name},${password},${s.hash},${s.tag},${s.expires}::timestamptz)
       ON CONFLICT(username_key) DO NOTHING RETURNING display_name,progress,revision,saved_at`;return r;
    },
    async find(key){const [r]=await sql`SELECT password_hash FROM pixel_accounts WHERE username_key=${key}`;return r;},
    async startSession(key,s){
      const [r]=await sql`UPDATE pixel_accounts SET session_hash=${s.hash},session_tag=${s.tag},session_expires_at=${s.expires}::timestamptz
       WHERE username_key=${key} RETURNING display_name,progress,revision,saved_at`;return r;
    },
    async endSession(hash,tag){
      await sql`UPDATE pixel_accounts SET session_hash=NULL,session_tag=NULL,session_expires_at=NULL WHERE session_hash=${hash} AND session_tag=${tag}`;
    },
    async sessionExists(hash,tag){
      const [r]=await sql`SELECT 1 AS valid FROM pixel_accounts WHERE session_hash=${hash} AND session_tag=${tag} AND session_expires_at>NOW()`;return Boolean(r);
    },
    async save(hash,tag,revision,progress,rebase=false){
      // Lock the matching revision; balance updates and score credits are atomic.
      // A repeated/stale save cannot add the same earnings twice. A reset or
      // imported save creates a new baseline without crediting historical money.
      const [r]=await sql`WITH prior AS MATERIALIZED (
          SELECT username_key,progress,saved_at FROM pixel_accounts
          WHERE session_hash=${hash} AND session_tag=${tag} AND session_expires_at>NOW() AND revision=${revision}
          FOR UPDATE
        ), saved AS (
          UPDATE pixel_accounts AS a SET progress=${JSON.stringify(progress)}::jsonb,revision=a.revision+1,saved_at=NOW()
          FROM prior WHERE a.username_key=prior.username_key AND a.revision=${revision}
          RETURNING a.username_key,a.progress,a.revision,a.saved_at,prior.progress AS old_progress,prior.saved_at AS old_saved_at
        ), delta AS (
          SELECT username_key,saved_at,old_saved_at,
            GREATEST(0,(progress->>'earned')::numeric-(old_progress->>'earned')::numeric) AS gain,
            GREATEST(0,EXTRACT(EPOCH FROM (saved_at-old_saved_at))) AS seconds,
            GREATEST(pixel_leaderboard_income(old_progress),pixel_leaderboard_income(progress)) AS rate,
            CASE WHEN COALESCE((progress->>'rewardCooldownUntil')::numeric,0)>COALESCE((old_progress->>'rewardCooldownUntil')::numeric,0)
                 THEN 1 ELSE 0 END AS reward
          FROM saved WHERE NOT ${rebase}::boolean AND old_progress IS NOT NULL AND old_saved_at IS NOT NULL
        ), allocation AS (
          -- Split earnings over UTC dates; offline earnings cover at most 4h.
          SELECT username_key,
            GREATEST(old_saved_at,saved_at-INTERVAL '4 hours') AT TIME ZONE 'UTC' AS start_at,
            saved_at AT TIME ZONE 'UTC' AS end_at,
            LEAST(gain, rate*(2*(seconds+5)+300*(FLOOR(seconds/120)+reward))) AS total
          FROM delta WHERE gain>0 AND rate>0
        ), shares AS (
          SELECT username_key,day_start::date AS score_day,
            ROUND(CASE WHEN end_at<=start_at THEN total ELSE total*
              GREATEST(0,EXTRACT(EPOCH FROM (LEAST(end_at,day_start+INTERVAL '1 day')-GREATEST(start_at,day_start))))/
              EXTRACT(EPOCH FROM (end_at-start_at)) END,6) AS earned
          FROM allocation CROSS JOIN LATERAL generate_series(
            date_trunc('day',LEAST(start_at,end_at)),date_trunc('day',end_at),INTERVAL '1 day') AS days(day_start)
        ), credited AS (
          INSERT INTO pixel_leaderboard_daily(username_key,score_day,earned)
          SELECT username_key,score_day,earned FROM shares WHERE earned>0
          ON CONFLICT(username_key,score_day) DO UPDATE
          SET earned=pixel_leaderboard_daily.earned+EXCLUDED.earned
          RETURNING username_key
        )
        SELECT revision,saved_at FROM saved`;return r;
    },
    async leaderboard(hash,tag,period,page){
      const offset=page*25;
      // Only display name, rank and in-game earnings leave the server. The viewer
      // must be authenticated, and receives their own rank even on another page.
      const [r]=await sql`WITH viewer AS (
          SELECT username_key FROM pixel_accounts
          WHERE session_hash=${hash} AND session_tag=${tag} AND session_expires_at>NOW()
        ), bounds AS (
          SELECT (NOW() AT TIME ZONE 'UTC')::date AS today,
            CASE ${period}::text
              WHEN 'weekly' THEN date_trunc('week',NOW() AT TIME ZONE 'UTC')::date
              WHEN 'monthly' THEN date_trunc('month',NOW() AT TIME ZONE 'UTC')::date
              ELSE (NOW() AT TIME ZONE 'UTC')::date
            END AS start,
            CASE ${period}::text
              WHEN 'weekly' THEN (date_trunc('week',NOW() AT TIME ZONE 'UTC')+INTERVAL '7 days')::date
              WHEN 'monthly' THEN (date_trunc('month',NOW() AT TIME ZONE 'UTC')+INTERVAL '1 month')::date
              ELSE ((NOW() AT TIME ZONE 'UTC')::date+1)
            END AS finish
        ), totals AS (
          SELECT d.username_key,FLOOR(SUM(d.earned)) AS earned
          FROM pixel_leaderboard_daily d CROSS JOIN bounds b
          WHERE d.score_day BETWEEN b.start AND b.today GROUP BY d.username_key
        ), ranked AS (
          SELECT a.username_key,a.display_name AS name,COALESCE(t.earned,0) AS earned,
            ROW_NUMBER() OVER(ORDER BY COALESCE(t.earned,0) DESC,a.username_key ASC)::integer AS rank
          FROM pixel_accounts a LEFT JOIN totals t USING(username_key)
        ), paged AS (
          SELECT rank,name,earned,username_key=(SELECT username_key FROM viewer) AS mine
          FROM ranked ORDER BY rank LIMIT 25 OFFSET ${offset}
        )
        SELECT (SELECT COUNT(*)::integer FROM ranked) AS total,
          (SELECT COALESCE(jsonb_agg(jsonb_build_object('rank',rank,'name',name,'earned',earned,'mine',mine) ORDER BY rank),'[]'::jsonb) FROM paged) AS rows,
          (SELECT jsonb_build_object('rank',rank,'name',name,'earned',earned) FROM ranked WHERE username_key=viewer.username_key) AS me,
          (SELECT start::text FROM bounds) AS "periodStart",
          (SELECT finish::text FROM bounds) AS "periodEnd"
        FROM viewer`;
      return r?{...r,period,page,updatedAt:Date.now()}:null;
    }
  };
}
