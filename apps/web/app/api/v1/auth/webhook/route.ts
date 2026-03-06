import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { Webhook } from 'svix';
import { db } from '@meos/db';
import { users, organizations, orgMemberships } from '@meos/db/src/schema';
import { eq } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

interface ClerkUserEvent {
  data: {
    id: string;
    email_addresses: Array<{ email_address: string }>;
    first_name: string | null;
    last_name: string | null;
    image_url: string | null;
  };
  type: string;
}

interface ClerkOrgEvent {
  data: {
    id: string;
    name: string;
    slug: string;
  };
  type: string;
}

interface ClerkMembershipEvent {
  data: {
    id: string;
    organization: { id: string };
    public_user_data: { user_id: string };
    role: string;
  };
  type: string;
}

export async function POST(req: Request) {
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;

  if (!WEBHOOK_SECRET) {
    console.error('[Webhook] CLERK_WEBHOOK_SECRET not set');
    return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 });
  }

  // Verify Svix signature
  const headerPayload = await headers();
  const svixId = headerPayload.get('svix-id');
  const svixTimestamp = headerPayload.get('svix-timestamp');
  const svixSignature = headerPayload.get('svix-signature');

  if (!svixId || !svixTimestamp || !svixSignature) {
    return NextResponse.json({ error: 'Missing Svix headers' }, { status: 400 });
  }

  const body = await req.text();

  let event: { type: string; data: Record<string, unknown> };
  try {
    const wh = new Webhook(WEBHOOK_SECRET);
    event = wh.verify(body, {
      'svix-id': svixId,
      'svix-timestamp': svixTimestamp,
      'svix-signature': svixSignature,
    }) as typeof event;
  } catch (err) {
    console.error('[Webhook] Signature verification failed:', err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  try {
    switch (event.type) {
      // ── User events ──
      case 'user.created':
      case 'user.updated': {
        const userData = event as unknown as ClerkUserEvent;
        const { id, email_addresses, first_name, last_name, image_url } = userData.data;
        const email = email_addresses[0]?.email_address ?? '';
        const fullName = [first_name, last_name].filter(Boolean).join(' ') || 'User';

        await db
          .insert(users)
          .values({
            clerkUserId: id,
            email,
            fullName,
            avatarUrl: image_url,
          })
          .onConflictDoUpdate({
            target: users.clerkUserId,
            set: { email, fullName, avatarUrl: image_url },
          });
        break;
      }

      // ── Organization events ──
      case 'organization.created':
      case 'organization.updated': {
        const orgData = event as unknown as ClerkOrgEvent;
        const { id, name, slug } = orgData.data;

        await db
          .insert(organizations)
          .values({
            clerkOrgId: id,
            name,
            slug: slug || id,
          })
          .onConflictDoUpdate({
            target: organizations.clerkOrgId,
            set: { name, slug: slug || id },
          });
        break;
      }

      // ── Membership events ──
      case 'organizationMembership.created':
      case 'organizationMembership.updated': {
        const memberData = event as unknown as ClerkMembershipEvent;
        const clerkOrgId = memberData.data.organization.id;
        const clerkUserId = memberData.data.public_user_data.user_id;
        const role = mapClerkRole(memberData.data.role);

        // Look up internal IDs
        const [org] = await db.select().from(organizations).where(eq(organizations.clerkOrgId, clerkOrgId)).limit(1);
        const [user] = await db.select().from(users).where(eq(users.clerkUserId, clerkUserId)).limit(1);

        if (org && user) {
          await db
            .insert(orgMemberships)
            .values({
              organizationId: org.id,
              userId: user.id,
              role,
            })
            .onConflictDoUpdate({
              target: [orgMemberships.organizationId, orgMemberships.userId],
              set: { role },
            });
        }
        break;
      }

      case 'organizationMembership.deleted': {
        const memberData = event as unknown as ClerkMembershipEvent;
        const clerkOrgId = memberData.data.organization.id;
        const clerkUserId = memberData.data.public_user_data.user_id;

        const [org] = await db.select().from(organizations).where(eq(organizations.clerkOrgId, clerkOrgId)).limit(1);
        const [user] = await db.select().from(users).where(eq(users.clerkUserId, clerkUserId)).limit(1);

        if (org && user) {
          const { and } = await import('drizzle-orm');
          await db
            .delete(orgMemberships)
            .where(
              and(
                eq(orgMemberships.organizationId, org.id),
                eq(orgMemberships.userId, user.id),
              ),
            );
        }
        break;
      }

      default:
        console.log(`[Webhook] Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error(`[Webhook] Error processing ${event.type}:`, error);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}

function mapClerkRole(clerkRole: string): 'owner' | 'admin' | 'member' | 'viewer' {
  switch (clerkRole) {
    case 'org:admin':
      return 'admin';
    case 'org:member':
      return 'member';
    default:
      return 'member';
  }
}
