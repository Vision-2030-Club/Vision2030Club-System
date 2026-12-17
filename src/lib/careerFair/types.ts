/** What the career_fair_* functions answer (club migration 0079). */

export type CareerFairPublic = { name_en: string; name_ar: string; registration_open: boolean };

export type CareerFairCompany = {
  id: string;
  company_name: string;
  contact_name: string;
  /** One of the two, whichever they gave. */
  phone: string | null;
  email: string | null;
  sponsorship: boolean;
  created_at: string;
};

export type CareerFairStudent = {
  id: string;
  name: string;
  university: string;
  university_other: string | null;
  email: string;
  phone: string;
  created_at: string;
};

export type CareerFairOverview = {
  registration_open: boolean;
  /** Counts for every role, since 0080; before it only managers read, with the lists. */
  company_count?: number;
  sponsorship_count?: number;
  student_count?: number;
  /** The registrations Google Sheet (0080); null until it is made, and before 0080. */
  sheet_url?: string | null;
  /** Null for a project member: only managers, the Presidency and HR read the registrations. */
  companies: CareerFairCompany[] | null;
  students: CareerFairStudent[] | null;
};
