import { NextResponse } from 'next/server';
import type { Models } from 'node-appwrite';
import {
  generateHighEntropyToken,
  hashOpsLinkToken,
  hashOpsPasscode,
  validateOpsPasscodeFormat,
} from '@/lib/opsPasscode';
import { requireTeam, type TeamMember } from '@/lib/teamAuth';
import type { Provider } from '@/types/booking';

export const dynamic = 'force-dynamic';

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

export async function GET(request: Request) {
  try {
    const { app, member } = await requireTeam(request);
    const provider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', member.providerId);
    return noStoreJson({
      hasOpsBotConfigured: Boolean(provider.opsTelegramBotToken && provider.opsTelegramBotUsername),
      opsBotUsername: provider.opsTelegramBotUsername || '',
      hasOpsPasscode: Boolean(member.opsPasscodeHash),
      hasOpsTelegramLinked: Boolean(member.opsTelegramUserId && member.opsTelegramChatId),
    });
  } catch (error) {
    return noStoreJson(
      { error: error instanceof Error ? error.message : 'Access denied.' },
      (error as { status?: number }).status || 500,
    );
  }
}

export async function POST(request: Request) {
  try {
    const { app, member } = await requireTeam(request);
    const provider = await app.tablesDB.getRow<Provider & Models.Row>(app.databaseId, 'providers', member.providerId);
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? '');

    if (action === 'set_passcode') {
      const check = validateOpsPasscodeFormat(body.passcode);
      if (!check.ok) return noStoreJson({ error: check.error }, 400);
      await app.tablesDB.updateRow<TeamMember>({
        databaseId: app.databaseId,
        tableId: 'team_members',
        rowId: member.$id,
        data: {
          opsPasscodeHash: hashOpsPasscode(check.passcode),
          opsUnlockedUntil: '',
          opsLockState: '',
        },
      });
      return noStoreJson({ ok: true, hasOpsPasscode: true });
    }

    if (action === 'create_link') {
      if (!provider.opsTelegramBotToken || !provider.opsTelegramBotUsername) {
        return noStoreJson({ error: 'The studio owner has not connected the Ops Telegram Bot yet.' }, 400);
      }
      if (!member.opsPasscodeHash) {
        return noStoreJson({ error: 'Set your personal Ops Passcode first.' }, 400);
      }
      const rawToken = generateHighEntropyToken(20);
      await app.tablesDB.updateRow<TeamMember>({
        databaseId: app.databaseId,
        tableId: 'team_members',
        rowId: member.$id,
        data: { opsLinkToken: hashOpsLinkToken(rawToken) },
      });
      const opsLinkUrl = `https://t.me/${encodeURIComponent(provider.opsTelegramBotUsername)}?start=${encodeURIComponent(`link_${rawToken}`)}`;
      return noStoreJson({ opsLinkUrl });
    }

    return noStoreJson({ error: 'Choose a valid Ops action.' }, 400);
  } catch (error) {
    return noStoreJson(
      { error: error instanceof Error ? error.message : 'Could not update Ops settings.' },
      (error as { status?: number }).status || 500,
    );
  }
}
