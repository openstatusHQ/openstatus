declare const env: { STRIPE_SECRET_KEY: string };

export const key = env.STRIPE_SECRET_KEY;
export const isProduction = process.env.NODE_ENV === "production";
export const cwd = process.cwd();
