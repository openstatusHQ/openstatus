"use client";

import { ArrowUpRight } from "@openstatus/icons";
import { Text } from "@openstatus/ui/components/custom/text";
import { Button } from "@openstatus/ui/components/ui/button";
import NextLink from "next/link";

import { TERRAFORM_DOCS } from "@/app/(dashboard)/developers/constants";
import { FormCardGroup } from "@/components/content/form/card";
import {
  Section,
  SectionDescription,
  SectionGroup,
  SectionHeader,
  SectionTitle,
} from "@/components/content/layout/section";
import { FormApiKey } from "@/components/forms/settings/form-api-key";

export function Client() {
  return (
    <SectionGroup>
      <Section id="api">
        <SectionHeader>
          <SectionTitle>Authentication</SectionTitle>
          <SectionDescription>
            One key authenticates the REST API, the CLI, the Terraform provider
            and the MCP server.
          </SectionDescription>
        </SectionHeader>
        <FormCardGroup>
          <FormApiKey />
        </FormCardGroup>
      </Section>
      <Section id="terraform">
        <SectionHeader>
          <SectionTitle>Terraform</SectionTitle>
          <SectionDescription>
            Manage monitors, status pages and notifications as code with the
            openstatus provider. It authenticates with an API key.
          </SectionDescription>
        </SectionHeader>
        <Text as="div">
          <Button variant="outline" size="sm" asChild>
            <NextLink href={TERRAFORM_DOCS} target="_blank" rel="noreferrer">
              Terraform provider docs
              <ArrowUpRight />
            </NextLink>
          </Button>
        </Text>
      </Section>
    </SectionGroup>
  );
}
