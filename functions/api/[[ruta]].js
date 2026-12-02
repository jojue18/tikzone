// Cloudflare Pages Functions: todas las rutas /api/* pasan a la API de TikZone (../../api.js).
import { handle } from '../../api.js';

export const onRequest = ({ request, env }) => handle(request, env);
