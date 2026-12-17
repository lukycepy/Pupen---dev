import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { ISSUED_COLUMNS, OFFICE_BUCKET, SIGNER_KEY, loadSigner, shareHash } from '@/lib/office-server';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';
import { actionSchema } from './schema';
import { displayName } from '@/lib/real-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'office', 'view');
    const db = getServerSupabase();
    const [templates, issued, files, versions, comments, approvals, shares, mail, minutes, people, events, loans, gifts, downloads] = await Promise.all([
      db.from('doc_templates').select('*').order('name_cs'),
      db.from('doc_issued').select(ISSUED_COLUMNS).order('created_at', { ascending: false }).limit(1000),
      db.from('doc_files').select('id, title, folder, tags, visibility, version, valid_until, responsible_id, event_id, checklist, search_text, created_at').order('created_at', { ascending: false }).limit(500),
      db.from('doc_versions').select('file_id, version, filename, size, note, created_at').order('version', { ascending: false }).limit(2000),
      db.from('doc_comments').select('id, file_id, author_id, body, created_at').order('created_at').limit(2000),
      db.from('doc_approvals').select('file_id, version, user_id, status, decided_at').limit(2000),
      db.from('doc_shares').select('id, file_id, note, expires_at').gt('expires_at', new Date().toISOString()),
      db.from('doc_mail').select('*').order('received_on', { ascending: false }).limit(300),
      db.from('doc_minutes').select('*').order('meeting_date', { ascending: false }).limit(200),
      db.from('profiles').select('id, full_name, username, role, is_member').eq('is_active', true).order('full_name').limit(1000),
      db.from('events').select('id, title_cs, starts_at').order('starts_at', { ascending: false }).limit(100),
      db.from('inv_loans').select('id, borrower_name, starts_at, status').in('status', ['approved', 'issued', 'returned']).order('starts_at', { ascending: false }).limit(100),
      db.from('shop_codes').select('code, value').eq('kind', 'voucher').eq('active', true).limit(300),
      db.from('doc_access_log').select('file_id, issued_id, user_id, via, created_at').order('created_at', { ascending: false }).limit(200),
    ]);
    for (const r of [templates, issued, files, versions, comments, approvals, shares, mail, minutes, people]) if (r.error) throw r.error;
    return NextResponse.json(
      {
        me: ctx.user.id,
        templates: templates.data,
        issued: issued.data,
        files: files.data,
        versions: versions.data,
        comments: comments.data,
        approvals: approvals.data,
        shares: shares.data,
        mail: mail.data,
        minutes: minutes.data,
        people: (people.data ?? []).map((p) => ({ id: p.id, name: displayName(p), staff: p.role !== 'member', member: p.is_member })),
        events: events.data ?? [],
        loans: loans.data ?? [],
        gifts: gifts.data ?? [],
        downloads: downloads.data ?? [],
        signer: await loadSigner(),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/office');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'office', 'edit');
    const parsed = actionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const db = getServerSupabase();
    const ok = <T extends { error: { message: string } | null }>(r: T): T => {
      if (r.error) throw r.error;
      return r;
    };
    let result: Record<string, unknown> = { ok: true };

    switch (body.action) {
      case 'template':
        ok(await db.from('doc_templates').upsert({ key: body.key, ...body.row, updated_at: new Date().toISOString() }));
        break;
      case 'revoke':
        ok(await db.from('doc_issued').update({ revoked_at: new Date().toISOString(), revoke_reason: body.reason }).eq('id', body.id).is('revoked_at', null));
        break;
      case 'file':
        if (body.id) ok(await db.from('doc_files').update({ ...body.row, reminded_on: null }).eq('id', body.id));
        else result = { ok: true, id: (ok(await db.from('doc_files').insert(body.row).select('id').single()).data as { id: string }).id };
        break;
      case 'file_delete': {
        const { data } = ok(await db.from('doc_versions').select('path').eq('file_id', body.id));
        if (data?.length) ok(await db.storage.from(OFFICE_BUCKET).remove(data.map((v) => v.path as string)));
        ok(await db.from('doc_files').delete().eq('id', body.id));
        break;
      }
      case 'comment':
        ok(await db.from('doc_comments').insert({ file_id: body.file_id, body: body.body, author_id: ctx.user.id }));
        break;
      case 'approval_request': {
        const { data: file } = ok(await db.from('doc_files').select('version').eq('id', body.file_id).maybeSingle());
        if (!file?.version) return jsonError('invalid_status', 409);
        ok(await db.from('doc_approvals').upsert(body.users.map((user_id) => ({ file_id: body.file_id, version: file.version, user_id })), { ignoreDuplicates: true }));
        break;
      }
      case 'approve': {
        // Podepsat lze jen vlastní čekající žádost ke konkrétní verzi.
        const { data } = ok(await db.from('doc_approvals').update({ status: body.status, decided_at: new Date().toISOString() }).match({ file_id: body.file_id, version: body.version, user_id: ctx.user.id, status: 'pending' }).select('file_id'));
        if (!data?.length) return jsonError('invalid_status', 409);
        break;
      }
      case 'share': {
        const token = randomBytes(24).toString('hex');
        ok(await db.from('doc_shares').insert({ file_id: body.file_id, token_hash: shareHash(token), note: body.note, expires_at: new Date(Date.now() + body.days * 86_400_000).toISOString() }));
        // Odkaz se ukáže jen jednou; v DB zůstává pouze otisk.
        result = { ok: true, url: `${getPublicBaseUrl()}/api/office/download?token=${token}` };
        break;
      }
      case 'share_delete':
        ok(await db.from('doc_shares').delete().eq('id', body.id));
        break;
      case 'mail':
        ok(body.id ? await db.from('doc_mail').update(body.row).eq('id', body.id) : await db.from('doc_mail').insert(body.row));
        break;
      case 'minutes':
        ok(body.id ? await db.from('doc_minutes').update(body.row).eq('id', body.id) : await db.from('doc_minutes').insert(body.row));
        break;
      case 'minutes_tasks': {
        await requireModulePermission(req, 'tasks', 'edit');
        const { data: claimed } = ok(await db.from('doc_minutes').update({ tasks_at: new Date().toISOString() }).eq('id', body.id).is('tasks_at', null).select('title, items'));
        if (!claimed?.length) return jsonError('invalid_status', 409);
        let count = 0;
        for (const item of (claimed[0].items as { task: string; assignee: string | null; due: string | null; decision: string }[]).filter((i) => i.task)) {
          const { data: task } = ok(await db.from('tasks').insert({ title: item.task, description: `${claimed[0].title}\n${item.decision}`.slice(0, 8000), due_date: item.due, position: Date.now() + count, created_by: ctx.user.id }).select('id').single());
          if (item.assignee) ok(await db.from('task_assignees').insert({ task_id: (task as { id: string }).id, user_id: item.assignee }));
          count++;
        }
        result = { ok: true, count };
        break;
      }
      case 'signer': {
        if (ctx.profile.role !== 'superadmin') return jsonError('forbidden', 403);
        const current = await loadSigner();
        ok(await db.from('site_settings').upsert({ key: SIGNER_KEY, value: { ...current, name: body.name, role: body.role, allowed: body.allowed }, is_public: false }, { onConflict: 'key' }));
        break;
      }
    }
    await logAdminAction(ctx, { action: `office.${body.action}`, targetType: 'office', targetId: ('id' in body && body.id) || ('file_id' in body && body.file_id) || 'office' });
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/office');
  }
}
