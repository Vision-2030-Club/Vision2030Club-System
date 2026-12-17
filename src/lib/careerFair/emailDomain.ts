import 'server-only';
import { Resolver } from 'node:dns/promises';

/**
 * Whether the part after the @ exists on the internet, which catches
 * "gmail.con". Only a definite "no such domain" says no: a slow or failing
 * lookup must never turn away a real person.
 */
export async function emailDomainExists(email: string): Promise<boolean> {
  try {
    await new Resolver({ timeout: 2000, tries: 1 }).resolveMx(email.slice(email.lastIndexOf('@') + 1));
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOTFOUND';
  }
}
