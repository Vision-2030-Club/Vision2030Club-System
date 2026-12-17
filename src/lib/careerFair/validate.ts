import { FAIR_UNIVERSITIES } from '@/lib/careerFair/universities';
import { internationalPhone } from '@/lib/quroosh/phones';

/**
 * The rules of the career fair's two registration forms (0079), and the one
 * spelling each answer is stored in. The forms run them to mark the wrong
 * fields before sending; the server action runs them again and decides.
 *
 * A field's problem is a key of `careerFair.errors` in the catalogs.
 */

/** In the order the registration page offers them. */
export const KINDS = ['company', 'student'] as const;
export type Kind = (typeof KINDS)[number];

export type CompanyInput = {
  company_name: string;
  contact_name: string;
  phone: string | null;
  email: string | null;
  sponsorship: boolean;
};

export type StudentInput = {
  name: string;
  university: string;
  university_other: string | null;
  email: string;
  phone: string;
};

export type Problems = Record<string, string>;
export type Checked<T> = { value: T; problems: null } | { value: null; problems: Problems };

const MAX_NAME = 200;

/** One form of each letter, no invisible direction marks, single spaces. */
function tidy(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const NAME_WORD = /^[\p{L}\p{M}'’.-]+$/u;

/** A person's name: two words or more, letters only. Null when it is not. */
export function personName(typed: string): string | null {
  const name = tidy(typed);
  const words = name.split(' ');
  if (name.length > MAX_NAME || !words.every((word) => NAME_WORD.test(word))) return null;
  // An initial ("A.") may be part of a name, but is not one of the two words.
  const full = words.filter((word) => (word.match(/\p{L}/gu) ?? []).length >= 2);
  return full.length >= 2 ? name : null;
}

const EMAIL =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** An email address in lower case, or null when it is not one. */
export function emailAddress(typed: string): string | null {
  const email = tidy(typed).toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

/**
 * A phone number as E.164 (+966501234567). A Saudi number may be typed any
 * usual way; one from abroad needs its + or 00. Letters are refused rather
 * than skipped, so "05012345six7" is not quietly shortened.
 */
export function phoneNumber(typed: string): string | null {
  const phone = tidy(typed);
  return /[^\p{Nd}\s()+.-]/u.test(phone) ? null : internationalPhone('SA', phone);
}

/** The same, refusing a Saudi number that is not a mobile. */
export function mobileNumber(typed: string): string | null {
  const phone = phoneNumber(typed);
  return phone?.startsWith('+966') && !phone.startsWith('+9665') ? null : phone;
}

function field(formData: FormData, key: string): string {
  return tidy(String(formData.get(key) ?? ''));
}

export function checkCompany(formData: FormData): Checked<CompanyInput> {
  const problems: Problems = {};

  // Not the two-word rule: plenty of companies have a one-word name.
  const company = field(formData, 'company_name');
  if (company.length < 2 || company.length > MAX_NAME) problems.company_name = 'company_invalid';

  const contactName = personName(field(formData, 'contact_name'));
  if (!contactName) problems.contact_name = 'name_invalid';

  // One question, two kinds of answer: an @ makes it an email.
  const contact = field(formData, 'contact');
  const isEmail = contact.includes('@');
  const email = isEmail ? emailAddress(contact) : null;
  const phone = isEmail ? null : phoneNumber(contact);
  if (isEmail && !email) problems.contact = 'email_invalid';
  if (!isEmail && !phone) problems.contact = /^[^\p{L}]+$/u.test(contact) ? 'phone_invalid' : 'contact_invalid';

  const sponsorship = field(formData, 'sponsorship');
  if (sponsorship !== 'yes' && sponsorship !== 'no') problems.sponsorship = 'sponsorship_missing';

  if (!contactName || Object.keys(problems).length > 0) return { value: null, problems };
  return {
    value: { company_name: company, contact_name: contactName, phone, email, sponsorship: sponsorship === 'yes' },
    problems: null,
  };
}

export function checkStudent(formData: FormData): Checked<StudentInput> {
  const problems: Problems = {};

  const name = personName(field(formData, 'name'));
  if (!name) problems.name = 'name_invalid';

  const university = field(formData, 'university');
  if (!(FAIR_UNIVERSITIES as readonly string[]).includes(university)) problems.university = 'university_missing';
  const other = university === 'other' ? field(formData, 'university_other') : null;
  if (other !== null && (other.length < 2 || other.length > MAX_NAME)) {
    problems.university_other = 'university_other_missing';
  }

  const email = emailAddress(field(formData, 'email'));
  if (!email) problems.email = 'email_invalid';

  const phone = mobileNumber(field(formData, 'phone'));
  if (!phone) problems.phone = 'mobile_invalid';

  if (!name || !email || !phone || Object.keys(problems).length > 0) return { value: null, problems };
  return { value: { name, university, university_other: other, email, phone }, problems: null };
}
