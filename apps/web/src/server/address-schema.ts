import { z } from "zod";
import { hasSubdivisions, postalCodeProblem, phoneValueProblem } from "@bs/domain/addresses";

/** Body of the saved-address endpoints (create and edit). The state and postal rules follow the country. */
export const AddressBody = z.object({
  name: z.string().trim().min(1, "Enter the recipient name").max(120),
  phone: z.string().trim().max(20),
  line1: z.string().trim().min(1, "Enter the address").max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1, "Enter the city").max(80),
  stateCode: z.string().trim().max(80),
  pincode: z.string().trim().max(12),
  country: z.string().trim().length(2).toUpperCase().default("IN"),
  type: z.enum(["home", "work", "other"]).default("home"),
  isDefault: z.boolean().default(false),
}).superRefine((a, ctx) => {
  const phone = phoneValueProblem(a.phone, a.country);
  if (phone) ctx.addIssue({ code: "custom", path: ["phone"], message: "Enter a valid phone number" });
  if (hasSubdivisions(a.country) && !a.stateCode) ctx.addIssue({ code: "custom", path: ["stateCode"], message: "Enter the state" });
  if (postalCodeProblem(a.country, a.pincode)) ctx.addIssue({ code: "custom", path: ["pincode"], message: a.country === "IN" ? "Enter a valid 6-digit pincode" : "Enter a valid postal code" });
});
