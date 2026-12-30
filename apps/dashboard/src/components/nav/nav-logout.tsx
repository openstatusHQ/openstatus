"use client";

import { Logout } from "@openstatus/icons";
import { Icon } from "@openstatus/ui/components/custom/icon";
import { Button } from "@openstatus/ui/components/ui/button";
import { signOut } from "next-auth/react";

export function NavLogout({
  onClick,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children" | "className">) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) signOut();
      }}
      {...props}
    >
      <Icon icon={Logout} size="3" />
      Log out
    </Button>
  );
}
