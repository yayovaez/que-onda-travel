# Supabase migration recovery inventory

This file records the migration history currently reported by the connected Supabase project. It is an inventory, **not executable SQL**.

The repository currently has no `supabase/migrations/` directory, while the remote project reports the following 17 applied versions:

| Version | Remote migration name |
|---|---|
| 20261112174042 | customer_reviews_and_private_media |
| 20261112182234 | create_booking_requests |
| 20261112184238 | admin_review_moderation |
| 20261112195526 | booking_phone_and_completed_status |
| 20261116214537 | create_push_subscriptions |
| 20261116214629 | trigger_push_on_new_booking |
| 20261116214654 | secure_push_config_and_delivery |
| 20261116215027 | add_push_notifications_for_customer_reviews |
| 20261117001029 | vehicle_availability_calendar |
| 20261117063943 | add_booking_email_notifications |
| 20261117063953 | fix_booking_email_trigger_auth |
| 20261118223236 | add_booking_payment_method |
| 20261118224054 | track_cash_received_by_admin |
| 20261119015009 | add_mercadopago_checkout_fields |
| 20261202211635 | make_mercadopago_checkout_completion_idempotent |
| 20261202211722 | restrict_public_booking_inserts_to_unpaid_cash |
| 20261203000315 | qot_moments_scheduler_security |

## Recovery rules

1. Do not create placeholder SQL files using only the migration names. Their original SQL, ordering, data operations, policies, triggers, and function definitions cannot be inferred safely from the history table.
2. Recover the original migration files from the source machine, backup, or previous repository before claiming historical reproducibility.
3. If the originals are unavailable, use the Supabase CLI against a separate local working copy to pull a **current schema baseline** from the remote project. Review the generated SQL and its coverage before committing it. A baseline is not a reconstruction of the 17 historical migrations.
4. Do not run `migration repair`, `db push`, or any command that changes remote migration history as part of recovery without a separate reviewed plan.
5. Before using migrations in CI or another environment, validate the chain against an isolated database with `supabase db reset`.

## Current state

- Remote history was read-only inspected on 2026-12-03.
- No SQL migrations were applied, repaired, or removed.
- No production schema or data was changed during this inventory.
