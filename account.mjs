import { getDatabase } from '@netlify/database';
import { makeHandler } from './lib/accounts.mjs';
import { postgresRepo } from './lib/postgres.mjs';

let handler;
export default async (request, context) => {
  try {
    handler ||= makeHandler(postgresRepo(getDatabase()));
    return await handler(request,context);
  } catch (error) {
    console.error('pixel account database unavailable:',error?.name||'Error');
    return Response.json({error:'service'},{status:503,headers:{'Cache-Control':'no-store'}});
  }
};
export const config = { path: '/api/account', method: 'POST' };
