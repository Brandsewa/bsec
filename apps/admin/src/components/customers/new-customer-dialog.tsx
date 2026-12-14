import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Alert, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldLabel, Input, SimpleSelect, Textarea, toast } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { INDIAN_STATES } from "../../lib/india.ts";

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
    address?: { fullName: string; line1: string; line2?: string | undefined; city: string; state: string; pincode: string } | undefined,
  ) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");
  const [tags, setTags] = useState("");
  const [note, setNote] = useState("");

  const createCustomer = useMutation(
    orpc.admin.customers.create.mutationOptions({
      onSuccess: (res) => {
        toast.success(`Customer ${res.customer.name || res.customer.email} created`);
        const hasAddr = line1.trim() && city.trim() && state.trim() && pincode.trim();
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
              }
            : undefined,
        );
        onOpenChange(false);
      },
    }),
  );

  const canSave = name.trim() && email.trim() && (!pincode || /^\d{6}$/.test(pincode));

  function handleSave() {
    if (!canSave) return;
    const parsedTags = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const hasAddr = line1.trim() && city.trim() && state.trim() && pincode.trim();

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
            <Input id="dlg-cust-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98XXXXXXXX" />
          </Field>

          <p className="mt-2 text-xs font-semibold text-muted-foreground uppercase">Default address (optional)</p>
          <Field>
            <FieldLabel htmlFor="dlg-cust-addr1">Address line 1</FieldLabel>
            <Input id="dlg-cust-addr1" value={line1} onChange={(e) => setLine1(e.target.value)} placeholder="Flat 402, Greenfield Apts" />
          </Field>
          <Field>
            <FieldLabel htmlFor="dlg-cust-addr2">Address line 2</FieldLabel>
            <Input id="dlg-cust-addr2" value={line2} onChange={(e) => setLine2(e.target.value)} placeholder="MG Road, Sector 14" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="dlg-cust-city">City</FieldLabel>
              <Input id="dlg-cust-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bengaluru" />
            </Field>
            <Field>
              <FieldLabel htmlFor="dlg-cust-state">State</FieldLabel>
              <SimpleSelect
                id="dlg-cust-state"
                value={state}
                onChange={setState}
                placeholder="Select state"
                options={INDIAN_STATES.map((s) => ({ value: s, label: s }))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="dlg-cust-pin">PIN code</FieldLabel>
              <Input
                id="dlg-cust-pin"
                maxLength={6}
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
                placeholder="560001"
              />
            </Field>
          </div>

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
