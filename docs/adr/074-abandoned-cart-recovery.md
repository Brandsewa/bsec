# ADR-074: Abandoned cart recovery emails and links

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan reference:** owner task log 2026-12-25, item 6

## Context
The store's recovery switch and delay were ignored by the sweep, one email went out after a fixed hour, and its link opened an empty cart on any other device. Merchants want up to three automatic reminders, a message of their own for one cart, and to see what came back. A cart can hold the shopper's email and address, so whatever is in an email must not give them away.

## Decision
- **Reminders are rows.** `cart_recovery_messages` holds one row per email. An automatic one is unique on (store, cart, step), so a step cannot be sent twice. The sweep writes `queued` rows and, after committing, enqueues `cart.recovery_email`; the job claims a row (`queued` to `sending`) before sending and checks again that the shopper has not ordered or opted out. A crash after the claim leaves it unsent: at most once, never twice. A failed send is retried up to five times.
- **Off until switched on**, and only carts left after it was switched on (`abandoned.enabledAt`). Only the newest due step is sent, and none more than 48 hours late, so an outage or a new setting never produces a burst of old mail.
- **Signed links, nothing stored.** `HMAC(TENANT_SECRETS_KEY, purpose:store:cart:expiry)`. The address holds a cart id and an expiry. Restore links last 30 days, opt-out links a year.
- **A restored cart is a copy** unless the browser already holds that cart. The original's token, email and address are never handed to whoever opened the link. The copy records `carts.recovered_from_cart_id`; ordering from it marks the original recovered.
- **Opting out** stores a hash of the address per store (`cart_recovery_suppressions`). A customer who has unsubscribed from the store's marketing gets no reminders either. Reminders stay transactional (owner, 2026-10-05): no subscription is required.
- **Recovered by email** = an order (not cancelled, not a payment hold) from the cart or its copy, placed after a reminder for it was sent. Money is in the store currency.
- A merchant's subject and message are plain text, escaped into the template. A discount code must name an active shared discount; the discount engine still decides whether it applies.

## Consequences
- The web app needs `TENANT_SECRETS_KEY` to open links, as it already does for preview links. Changing that key ends links already sent.
- The sweep runs every 15 minutes, so a reminder can be up to 15 minutes late.
- Reminders stop for an order from the same cart, the same email, or the customer account that owns the cart or its email. A guest who orders from another cart with another email is not linked to the first, and can still get a reminder.

## Alternatives considered
- Sending the cart's own token in the link: simplest, but anyone forwarded the email would open a cart with the shopper's details.
- A stored token table: adds rows and clean-up for something a signature does.
- Marketing consent only: most shoppers at checkout have not subscribed; the owner classed these as order-related.
