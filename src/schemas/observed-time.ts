import { z } from "zod";

// Historical observations can omit seconds or the colon in a UTC offset.
// Validate the calendar date and preserve the original string for evidence.
const date = z.iso.date();
export const ObservedTimeSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/)
  .refine(value => date.safeParse(value.slice(0, 10)).success, "Invalid observation date");
