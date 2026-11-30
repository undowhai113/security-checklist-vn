import React from "react";
import {
  ChatCircleDots,
  CreditCard,
  DeviceMobile,
  EnvelopeSimple,
  Globe,
  Key,
  Laptop,
  LockKey,
  ShieldCheck,
  UserCheck,
  UsersThree,
  WifiHigh,
} from "@phosphor-icons/react";

interface Props {
  slug: string;
  size?: number;
}

export const CategoryIcon: React.FC<Props> = ({ slug, size = 18 }) => {
  switch (slug) {
    case "authentication":
      return <Key size={size} weight="duotone" aria-hidden="true" />;
    case "web-browsing":
      return <Globe size={size} weight="duotone" aria-hidden="true" />;
    case "email":
      return <EnvelopeSimple size={size} weight="duotone" aria-hidden="true" />;
    case "messaging":
      return <ChatCircleDots size={size} weight="duotone" aria-hidden="true" />;
    case "social-media":
      return <UsersThree size={size} weight="duotone" aria-hidden="true" />;
    case "networks":
      return <WifiHigh size={size} weight="duotone" aria-hidden="true" />;
    case "mobile-devices":
      return <DeviceMobile size={size} weight="duotone" aria-hidden="true" />;
    case "personal-computers":
      return <Laptop size={size} weight="duotone" aria-hidden="true" />;
    case "personal-finance":
      return <CreditCard size={size} weight="duotone" aria-hidden="true" />;
    case "human-aspect":
      return <UserCheck size={size} weight="duotone" aria-hidden="true" />;
    case "physical-security":
      return <LockKey size={size} weight="duotone" aria-hidden="true" />;
    default:
      return <ShieldCheck size={size} weight="duotone" aria-hidden="true" />;
  }
};
