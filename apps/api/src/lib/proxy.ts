import type { Context } from 'hono'
import { TRUST_PROXY } from '../config'

/**
 * The scheme the browser used ('http' or 'https'), from the first X-Forwarded-Proto value; undefined without
 * TRUST_PROXY=1. A client can send its own, but it only decides what that client gets: a redirect, or an HSTS header
 * that browsers ignore over plain HTTP.
 */
export const browserScheme = (c: Context) => (TRUST_PROXY ? c.req.header('X-Forwarded-Proto')?.split(',')[0]?.trim().toLowerCase() : undefined)
