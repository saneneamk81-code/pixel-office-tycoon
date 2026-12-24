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
    async save(hash,tag,revision,progress){
      const [r]=await sql`UPDATE pixel_accounts SET progress=${JSON.stringify(progress)}::jsonb,revision=revision+1,saved_at=NOW()
       WHERE session_hash=${hash} AND session_tag=${tag} AND session_expires_at>NOW() AND revision=${revision}
       RETURNING revision,saved_at`;return r;
    }
  };
}
