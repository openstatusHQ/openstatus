export const key = process.env.STRIPE_SECRET_KEY; // expect: no-process-env
export const publicUrl = process.env["NEXT_PUBLIC_URL"]; // expect: no-process-env
export const everything = { ...process.env }; // expect: no-process-env
