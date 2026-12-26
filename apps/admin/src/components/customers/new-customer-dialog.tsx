import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AddressFields, Alert, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldLabel, Input, PhoneInput, Textarea, emptyAddress, toast } from "@bs/ui";
import { postalCodeProblem, hasSubdivisions } from "@bs/contracts/addresses";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { useStoreCountry } from "../../lib/store-country.ts";

export interface NewCustomer {
  id: string;
  name: string;
  email: string;
  phone: string | null;
}

/** Create a customer, from the Customers page or while building an order (D6). */
export function NewCustomerDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (
    customer: NewCustomer,
    address?: { fullName: string; line1: string; line2?: string | undefined; city: string; state: string; pincode: string; country: string } | undefined,
  ) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const storeCountry = useStoreCountry();
  const [address, setAddress] = useState(() => emptyAddress(storeCountry));
  const { line1, line2, city, state, country, postalCode: pincode } = address;
  // The address is optional; it is saved once the street, city and whatever this country needs are filled in.
  const hasAddr = Boolean(line1.trim() && city.trim() && (state.trim() || !hasSubdivisions(country)) && postalCodeProblem(country, pincode) === null);
  const started = Boolean(line1.trim() || city.trim() || pincode.trim());
  const [tags, setTags] = useState("");
  const [note, setNote] = useState("");

  const createCustomer = useMutation(
    orpc.admin.customers.create.mutationOptions({
      onSuccess: (res) => {
        toast.success(`Customer ${res.customer.name || res.customer.email} created`);
        onCreated(
          {
            id: res.customer.id,
            name: res.customer.name,
            email: res.customer.email,
            phone: res.customer.phone,
          },
          hasAddr
            ? {
                fullName: name.trim(),
                line1: line1.trim(),
                line2: line2.trim() || undefined,
                city: city.trim(),
                state: state.trim(),
                pincode: pincode.trim(),
                country,
              }
            : undefined,
        );
        onOpenChange(false);
      },
    }),
  );

  const canSave = name.trim() && email.trim() && (!started || hasAddr);

  function handleSave() {
    if (!canSave) return;
    const parsedTags = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    createCustomer.mutate({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim() || undefined,
      tags: parsedTags.length > 0 ? parsedTags : undefined,
      note: note.trim() || undefined,
      address: hasAddr
        ? {
            name: name.trim() || undefined,
            phone: phone.trim() || undefined,
            line1: line1.trim(),
            line2: line2.trim() || undefined,
            city: city.trim(),
            stateCode: state.trim(),
            pincode: pincode.trim(),
            country,
          }
        : undefined,
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New customer</DialogTitle>
          <DialogDescription>Add a customer record to this store.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 py-2">
          {createCustomer.isError ? <Alert variant="destructive">{errorMessage(createCustomer.error)}</Alert> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="dlg-cust-name">Full name *</FieldLabel>
              <Input id="dlg-cust-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Aarav Sharma" />
            </Field>
            <Field>
              <FieldLabel htmlFor="dlg-cust-email">Email *</FieldLabel>
              <Input id="dlg-cust-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="aarav@example.com" />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="dlg-cust-phone">Phone number</FieldLabel>
            <PhoneInput id="dlg-cust-phone" value={phone} onChange={setPhone} defaultCountry={storeCountry} />
          </Field>

          <p className="mt-2 text-xs font-semibold text-muted-foreground uppercase">Default address (optional)</p>
          <AddressFields idPrefix="dlg-cust" value={address} onChange={setAddress} />
          {started && !hasAddr ? <p className="text-xs text-muted-foreground">Finish the address, or clear it, to save.</p> : null}

          <Field>
            <FieldLabel htmlFor="dlg-cust-tags">Tags</FieldLabel>
            <Input id="dlg-cust-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="vip, wholesale (comma-separated)" />
          </Field>
          <Field>
            <FieldLabel htmlFor="dlg-cust-note">Staff note</FieldLabel>
            <Textarea id="dlg-cust-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Internal note about customer" />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!canSave || createCustomer.isPending} onClick={handleSave}>
            {createCustomer.isPending ? "Saving..." : "Save customer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
