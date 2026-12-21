import { z } from "zod";

// Hono validator callback for a zod schema: the parsed value, or a 400 with flattened issues.
export const parse =
  <T extends z.ZodType>(schema: T, message: string) =>
  (value: unknown, c: { json: (b: object, s: 400) => Response }) => {
    const result = schema.safeParse(value);
    return result.success
      ? (result.data as z.infer<T>)
      : c.json({ error: message, issues: z.flattenError(result.error) }, 400);
  };
