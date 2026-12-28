import {
  Account,
  AuditLog,
  Billing,
  type IconType,
  Integrations,
  Settings,
  Shield,
} from "@openstatus/icons";

export type SettingsTab = {
  value: string;
  label: string;
  description: string;
  icon: IconType;
  href: string;
  keywords?: string[];
};

// Single source of truth for the settings tab bar and the command-menu
// "Settings" group so their icons stay in sync.
export const SETTINGS_TABS = [
  {
    value: "general",
    label: "General",
    icon: Settings,
    description: "Manage your workspace settings.",
    href: "/settings/general",
    keywords: ["workspace"],
  },
  {
    value: "account",
    label: "Account",
    icon: Account,
    description: "Manage your account information.",
    href: "/settings/account",
    keywords: ["profile", "user"],
  },
  {
    value: "billing",
    label: "Billing",
    icon: Billing,
    description: "Manage your billing information and payment methods.",
    href: "/settings/billing",
    keywords: ["plan", "subscription", "upgrade"],
  },
  {
    value: "integrations",
    label: "Integrations",
    icon: Integrations,
    description: "Connect third-party services to your workspace.",
    href: "/settings/integrations",
  },
  {
    value: "sso",
    label: "SSO",
    icon: Shield,
    description: "Sign in to your workspace with your identity provider.",
    href: "/settings/sso",
    keywords: ["saml", "single sign-on", "okta", "identity"],
  },
  {
    value: "audit-logs",
    label: "Audit logs",
    icon: AuditLog,
    description: "See who changed what in your workspace.",
    href: "/settings/audit-logs",
    keywords: ["activity", "history"],
  },
] satisfies SettingsTab[];
