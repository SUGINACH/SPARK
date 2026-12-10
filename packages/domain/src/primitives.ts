import { z } from "zod";

/** Primitive schemas shared by every module of the domain package. */

export const Id = z.uuid();

/** A share between 0 and 1 (0.05 = 5%). */
export const Share = z.number().min(0).max(1);
