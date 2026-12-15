import { getWorkspaceAccessToken } from './firebaseService.ts';

async function wsFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getWorkspaceAccessToken();
  if (!token) {
    throw new Error(
      'Google Workspace session token is not active. Click "Sign in with Google" to authorize Google Workspace access.'
    );
  }

  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Workspace API error (${res.status}): ${errText.slice(0, 260) || res.statusText}`);
  }

  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

// 1. Google Calendar — Create Trip Booking Event
export async function createCalendarTripEvent(params: {
  summary: string;
  location: string;
  description: string;
  startDate: string; // YYYY-MM-DD
  endDate?: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  const start = params.startDate;
  const end = params.endDate && params.endDate > start ? params.endDate : start;
  return wsFetch<{ id: string; htmlLink: string }>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      body: JSON.stringify({
        summary: params.summary,
        location: params.location,
        description: params.description,
        start: { date: start },
        end: { date: end },
      }),
    }
  );
}

// 2. Google Docs — Create Travel Itinerary or Export Travel Note
export async function createTravelItineraryDoc(params: {
  title: string;
  bodyText: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  const doc = await wsFetch<{ documentId: string; title: string }>(
    'https://docs.googleapis.com/v1/documents',
    {
      method: 'POST',
      body: JSON.stringify({ title: params.title }),
    }
  );

  await wsFetch(`https://docs.googleapis.com/v1/documents/${doc.documentId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          insertText: {
            location: { index: 1 },
            text: params.bodyText,
          },
        },
      ],
    }),
  });

  return {
    documentId: doc.documentId,
    url: `https://docs.google.com/document/d/${doc.documentId}/edit`,
  };
}

// 3. Google Sheets — Export Bookings or Business Ledger
export async function exportBookingsToSheet(params: {
  title: string;
  rows: string[][];
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  const sheet = await wsFetch<{ spreadsheetId: string; spreadsheetUrl: string }>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: params.title },
      }),
    }
  );

  await wsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheet.spreadsheetId}/values/A1:append?valueInputOption=USER_ENTERED`,
    {
      method: 'POST',
      body: JSON.stringify({
        values: params.rows,
      }),
    }
  );

  return {
    spreadsheetId: sheet.spreadsheetId,
    url: sheet.spreadsheetUrl,
  };
}

// 4. Google Drive — List recent tourism files & save summary file
export async function listDriveTourismFiles() {
  return wsFetch<{ files: Array<{ id: string; name: string; mimeType: string; webViewLink?: string }> }>(
    'https://www.googleapis.com/drive/v3/files?pageSize=8&fields=files(id,name,mimeType,webViewLink)&orderBy=modifiedTime desc'
  );
}

export async function saveTripSummaryToDrive(params: {
  fileName: string;
  content: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  const token = getWorkspaceAccessToken();
  if (!token) throw new Error('Sign in with Google to save to Google Drive.');

  const boundary = 'tourism_portal_boundary_771';
  const metadata = JSON.stringify({
    name: params.fileName.endsWith('.txt') ? params.fileName : `${params.fileName}.txt`,
    mimeType: 'text/plain',
  });
  const multipart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${params.content}\r\n--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipart,
    }
  );
  if (!res.ok) {
    throw new Error(`Drive upload failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as { id: string; name: string; webViewLink?: string };
}

// 5. Gmail — Send booking summary / Read recent travel threads
export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  body: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  const rawEmail = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ].join('\r\n');

  const encoded = btoa(unescape(encodeURIComponent(rawEmail)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return wsFetch<{ id: string }>('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: encoded }),
  });
}

export async function listRecentGmailThreads() {
  const list = await wsFetch<{ messages?: Array<{ id: string }> }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5'
  );
  const items: Array<{ id: string; subject: string; snippet: string }> = [];
  for (const m of (list.messages || []).slice(0, 5)) {
    const detail = await wsFetch<{
      id: string;
      snippet?: string;
      payload?: { headers?: Array<{ name: string; value: string }> };
    }>(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=Subject`);
    const subj = detail.payload?.headers?.find((h) => h.name === 'Subject')?.value || '(No Subject)';
    items.push({ id: detail.id, subject: subj, snippet: detail.snippet || '' });
  }
  return items;
}

// 6. Google Slides — Create Destination Showcase Deck
export async function createDestinationSlidesDeck(params: {
  title: string;
  subtitle: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  const pres = await wsFetch<{ presentationId: string; title: string }>(
    'https://slides.googleapis.com/v1/presentations',
    {
      method: 'POST',
      body: JSON.stringify({ title: params.title }),
    }
  );
  return {
    presentationId: pres.presentationId,
    url: `https://docs.google.com/presentation/d/${pres.presentationId}/edit`,
    subtitle: params.subtitle,
  };
}

// 7. Google Tasks — Add Packing & Pre-Trip Checklist Task
export async function createTripChecklistTask(params: {
  title: string;
  notes: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  return wsFetch<{ id: string; title: string }>(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
    {
      method: 'POST',
      body: JSON.stringify({
        title: params.title,
        notes: params.notes,
      }),
    }
  );
}

// 8. Google Forms — Create Guest Feedback Survey
export async function createTourismFeedbackForm(params: {
  title: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  const form = await wsFetch<{ formId: string; responderUri: string }>(
    'https://forms.googleapis.com/v1/forms',
    {
      method: 'POST',
      body: JSON.stringify({
        info: {
          title: params.title,
          documentTitle: params.title,
        },
      }),
    }
  );

  await wsFetch(`https://forms.googleapis.com/v1/forms/${form.formId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          createItem: {
            item: {
              title: 'How was your local homestay, guide, or cultural experience?',
              questionItem: {
                question: {
                  required: true,
                  textQuestion: { paragraph: true },
                },
              },
            },
            location: { index: 0 },
          },
        },
      ],
    }),
  });

  return {
    formId: form.formId,
    responderUri: form.responderUri,
    editUrl: `https://docs.google.com/forms/d/${form.formId}/edit`,
  };
}

// 9. Google Meet — Create Host / Guide Video Consultation Space
export async function createHostMeetSpace(params: { confirmed: boolean }) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  return wsFetch<{ name: string; meetingUri: string; meetingCode: string }>(
    'https://meet.googleapis.com/v2/spaces',
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

// 10. Google Chat — List Spaces & Post Update
export async function listChatSpaces() {
  return wsFetch<{ spaces?: Array<{ name: string; displayName?: string; type?: string }> }>(
    'https://chat.googleapis.com/v1/spaces?pageSize=10'
  );
}

export async function postChatSpaceMessage(params: {
  spaceName: string;
  text: string;
  confirmed: boolean;
}) {
  if (!params.confirmed) throw new Error('Explicit user confirmation is required.');
  return wsFetch<{ name: string }>(`https://chat.googleapis.com/v1/${params.spaceName}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text: params.text }),
  });
}

// 11. Google Contacts — Read Travel Companions / Local Contacts
export async function listTravelContacts() {
  return wsFetch<{
    connections?: Array<{
      resourceName: string;
      names?: Array<{ displayName: string }>;
      emailAddresses?: Array<{ value: string }>;
    }>;
  }>('https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses&pageSize=10');
}
