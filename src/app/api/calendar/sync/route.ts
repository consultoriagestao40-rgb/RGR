import { NextRequest, NextResponse } from 'next/server';
import { getUsers, updateUser, getAllBlocks, getAllRituals, getRoles } from '@/lib/store';
import { isBlockScheduledForDate, isRitualScheduledForDate, filterOverriddenBlocksForDate } from '@/lib/frequency';
import { OperationalRole, RoutineBlock, DailyRitual, SystemUser } from '@/lib/types';

// Função auxiliar para renovar o access_token se estiver expirado
async function getValidAccessToken(user: SystemUser): Promise<string | null> {
  let token = user.googleCalendarToken;
  const refreshToken = user.googleRefreshToken;

  if (!token && !refreshToken) return null;

  // Testa se o token atual é válido fazendo uma chamada leve
  if (token) {
    const testRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (testRes.ok) return token;
  }

  // Se falhou ou não tem access_token, renova usando o refresh_token
  if (refreshToken) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId || '',
        client_secret: clientSecret || '',
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
      })
    });

    const refreshData = await refreshRes.json();
    if (refreshRes.ok && refreshData.access_token) {
      await updateUser(user.id, {
        googleCalendarToken: refreshData.access_token
      });
      return refreshData.access_token;
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId, date } = body;

    const targetDate = date || new Date().toISOString().split('T')[0];

    const users = await getUsers();
    const targetUser = users.find(u => u.id === userId);

    if (!targetUser) {
      return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 });
    }

    if (!targetUser.googleConnectedEmail) {
      return NextResponse.json({ error: 'Conta do Google Agenda não está conectada para este usuário' }, { status: 400 });
    }

    const accessToken = await getValidAccessToken(targetUser);
    if (!accessToken) {
      return NextResponse.json({ 
        error: 'Sessão do Google Calendar expirada. Por favor, reconecte sua conta do Google Agenda.' 
      }, { status: 401 });
    }

    // 1. Busca cadeiras atribuídas ao usuário
    // REGRA DE GOVERNANÇA: Se for admin/CEO ou acesso global, a agenda pessoal do Google recebe a cadeira da Diretoria/CEO
    // e os ritos de comitê/conselho executivos. Não deve poluir com dezenas de POPs operacionais de outras cadeiras de ponta.
    const allRoles: OperationalRole[] = await getRoles();
    const allowedRoleIds: string[] = targetUser.allowedRoleIds || [];
    const isGlobal = targetUser.roleType === 'admin' || allowedRoleIds.includes('*');
    
    let userRoles: OperationalRole[] = [];
    if (isGlobal) {
      // Para admin/CEO, prioriza cadeiras de Direção/Executiva ou defaultRoleId
      const dirRoles = allRoles.filter(r => 
        r.id === targetUser.defaultRoleId ||
        r.code?.includes('DIR') || 
        r.code?.includes('CEO') || 
        r.title.toLowerCase().includes('diretoria') ||
        r.title.toLowerCase().includes('presid')
      );
      userRoles = dirRoles.length > 0 ? dirRoles : (targetUser.defaultRoleId ? allRoles.filter(r => r.id === targetUser.defaultRoleId) : allRoles.slice(0, 1));
    } else {
      userRoles = allRoles.filter((r: OperationalRole) => allowedRoleIds.includes(r.id));
    }

    const userRoleIds: string[] = userRoles.map((r: OperationalRole) => r.id);

    // 2. Busca blocos e ritos programados para a data especificada
    const [allBlocks, allRituals]: [RoutineBlock[], DailyRitual[]] = await Promise.all([
      getAllBlocks(),
      getAllRituals()
    ]);

    // Ritos: ritos da própria cadeira do usuário OU sessões de conselho/diretoria onde o executivo despacha
    const scheduledRituals = allRituals.filter((r: DailyRitual) => {
      const isMyRole = userRoleIds.includes(r.roleId);
      const isCeoDispatch = isGlobal && (
        r.type === 'board_council' ||
        r.title.toLowerCase().includes('conselho') ||
        r.title.toLowerCase().includes('diretoria') ||
        r.title.toLowerCase().includes('comitê') ||
        r.title.toLowerCase().includes('mesa de despacho')
      );
      return (isMyRole || isCeoDispatch) && isRitualScheduledForDate(r, targetDate);
    });

    // Blocos de rotina: apenas da cadeira do próprio usuário (ex: CEO)
    // REGRA DE GOVERNANÇA: Se já existir um Rito agendado no mesmo horário ou com o mesmo objetivo,
    // não duplicamos criando o bloco de rotina no Google Calendar
    const ritualTimeSlots: string[] = scheduledRituals.map(r => r.timeSlot);
    const activeBlocksForDate = filterOverriddenBlocksForDate(
      allBlocks.filter((b: RoutineBlock) => userRoleIds.includes(b.roleId) && isBlockScheduledForDate(b, targetDate))
    );
    const scheduledBlocks = activeBlocksForDate.filter((b: RoutineBlock) => {
      const startTime = b.timeWindow ? b.timeWindow.split('-')[0].trim() : '';
      if (ritualTimeSlots.indexOf(startTime) !== -1) {
        return false;
      }
      return true;
    });

    // 3. Busca eventos existentes no Google Calendar para o dia alvo (para evitar duplicatas)
    const timeMin = `${targetDate}T00:00:00Z`;
    const timeMax = `${targetDate}T23:59:59Z`;
    
    const existingEventsRes = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${timeMin}&timeMax=${timeMax}&singleEvents=true`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );

    const existingEventsData = await existingEventsRes.json();
    const existingEvents = existingEventsData.items || [];

    // LIMPEZA AUTOMÁTICA DE EVENTOS DE OUTRAS CADEIRAS NÃO AUTORIZADAS / OBSOLETAS
    const validBlockIds: string[] = scheduledBlocks.map(b => b.id);
    const validRitualIds: string[] = scheduledRituals.map(r => r.id);

    for (let i = 0; i < existingEvents.length; i++) {
      const evt = existingEvents[i];
      const desc = evt.description || '';
      const isRgr = desc.indexOf('[rgr_meta:') !== -1 || (evt.summary && (evt.summary.indexOf('📋') === 0 || evt.summary.indexOf('🏛️') === 0));
      
      if (isRgr) {
        let isMine = false;
        for (let b = 0; b < validBlockIds.length; b++) {
          if (desc.indexOf(`block_id:${validBlockIds[b]}`) !== -1) {
            isMine = true;
            break;
          }
        }
        for (let r = 0; r < validRitualIds.length; r++) {
          if (desc.indexOf(`ritual_id:${validRitualIds[r]}`) !== -1) {
            isMine = true;
            break;
          }
        }

        if (!isMine) {
          try {
            await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${evt.id}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${accessToken}` }
            });
          } catch (e) {
            console.error('Erro ao deletar evento obsoleto:', e);
          }
        }
      }
    }

    let createdCount = 0;
    let updatedCount = 0;

    // 4. Cria ou atualiza RITOS DE GESTÃO / DESPACHO no Google Calendar
    for (const ritual of scheduledRituals) {
      const role = allRoles.find((r: OperationalRole) => r.id === ritual.roleId);
      const rolePrefix = role ? `[${role.code || role.title}] ` : '';
      const summary = `🏛️ ${rolePrefix}${ritual.title}`;
      
      const timeSlot = ritual.timeSlot || '09:00';
      const formattedTime = timeSlot.length === 5 ? `${timeSlot}:00` : timeSlot;
      const startDateTimeStr = `${targetDate}T${formattedTime}-03:00`;
      
      const [rHour, rMin] = timeSlot.split(':').map(Number);
      const totalMinutes = (rHour * 60 + rMin) + (ritual.durationMinutes || 30);
      const endHour = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
      const endMin = String(totalMinutes % 60).padStart(2, '0');
      const endDateTimeStr = `${targetDate}T${endHour}:${endMin}:00-03:00`;

      const description = [
        `Rito de Gestão / Governança RGR`,
        `Cadeira: ${role?.title || 'Operacional'} (${role?.code || ''})`,
        `Duração: ${ritual.durationMinutes || 30} min`,
        `\nPauta Prevista:`,
        ...(ritual.agendaItems || []).map((item: string, i: number) => `${i + 1}. ${item}`),
        `\nLink do RGR: https://rgr-liart-eight.vercel.app`
      ].join('\n');

      const existing = existingEvents.find((e: any) => 
        (e.description && e.description.includes(`ritual_id:${ritual.id}`)) || e.summary === summary
      );

      // Se a cadeira tem e-mail do operador configurado, adiciona como participante/convidado
      const attendees: { email: string }[] = [];
      if (role?.googleCalendarEmail && role.googleCalendarEmail.includes('@')) {
        attendees.push({ email: role.googleCalendarEmail.trim() });
      }

      const eventPayload: any = {
        summary,
        description: `${description}\n\n[rgr_meta: ritual_id:${ritual.id} | date:${targetDate}]`,
        start: {
          dateTime: startDateTimeStr,
          timeZone: 'America/Sao_Paulo'
        },
        end: {
          dateTime: endDateTimeStr,
          timeZone: 'America/Sao_Paulo'
        },
        colorId: '9' // Bold Blue para governança
      };

      if (attendees.length > 0) {
        eventPayload.attendees = attendees;
      }

      if (existing) {
        await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${existing.id}?sendUpdates=all`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(eventPayload)
        });
        updatedCount++;
      } else {
        await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(eventPayload)
        });
        createdCount++;
      }
    }

    // 5. Cria ou atualiza BLOCOS DE ROTINA / POPS no Google Calendar
    for (const block of scheduledBlocks) {
      const role = allRoles.find((r: OperationalRole) => r.id === block.roleId);
      const rolePrefix = role ? `[${role.code || role.title}] ` : '';
      const summary = `📋 ${rolePrefix}${block.title}`;

      let startTime = '08:00';
      let endTime = '09:00';
      if (block.timeWindow) {
        const parts = block.timeWindow.split('-').map((s: string) => s.trim());
        if (parts[0]) startTime = parts[0];
        if (parts[1]) endTime = parts[1];
      }

      const formattedStart = startTime.length === 5 ? `${startTime}:00` : startTime;
      const formattedEnd = endTime.length === 5 ? `${endTime}:00` : endTime;
      const startDateTimeStr = `${targetDate}T${formattedStart}-03:00`;
      const endDateTimeStr = `${targetDate}T${formattedEnd}-03:00`;

      const description = [
        `Bloco Operacional de Rotina Falconi (RGR)`,
        `Cadeira: ${role?.title || 'Operacional'} (${role?.code || ''})`,
        `Janela de Execução: ${block.timeWindow}`,
        `Entregável: ${block.deliverable}`,
        block.code ? `Código do POP: ${block.code} (${block.version || 'v1.0'})` : '',
        `\nLink do RGR: https://rgr-liart-eight.vercel.app`
      ].filter(Boolean).join('\n');

      const existing = existingEvents.find((e: any) => 
        (e.description && e.description.includes(`block_id:${block.id}`)) || e.summary === summary
      );

      // Se a cadeira tem e-mail do operador configurado, adiciona como participante/convidado
      const attendees: { email: string }[] = [];
      if (role?.googleCalendarEmail && role.googleCalendarEmail.includes('@')) {
        attendees.push({ email: role.googleCalendarEmail.trim() });
      }

      const eventPayload: any = {
        summary,
        description: `${description}\n\n[rgr_meta: block_id:${block.id} | date:${targetDate}]`,
        start: {
          dateTime: startDateTimeStr,
          timeZone: 'America/Sao_Paulo'
        },
        end: {
          dateTime: endDateTimeStr,
          timeZone: 'America/Sao_Paulo'
        },
        colorId: '2' // Verde sálvia para rotina diária
      };

      if (attendees.length > 0) {
        eventPayload.attendees = attendees;
      }

      if (existing) {
        await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${existing.id}?sendUpdates=all`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(eventPayload)
        });
        updatedCount++;
      } else {
        await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(eventPayload)
        });
        createdCount++;
      }
    }

    return NextResponse.json({
      success: true,
      targetDate,
      email: targetUser.googleConnectedEmail,
      stats: {
        scheduledRituals: scheduledRituals.length,
        scheduledBlocks: scheduledBlocks.length,
        created: createdCount,
        updated: updatedCount,
        totalEventsSynced: createdCount + updatedCount
      }
    });

  } catch (err: any) {
    console.error('Calendar sync error:', err);
    return NextResponse.json({ error: err.message || 'Erro durante sincronização da agenda' }, { status: 500 });
  }
}
