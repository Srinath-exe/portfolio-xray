// Vercel entry: every dynamic route (rewritten here by vercel.json) goes through the same handler as the local server.
import { handle } from '../lib/app.mjs';
export const config = { maxDuration: 30 };
export default handle;
