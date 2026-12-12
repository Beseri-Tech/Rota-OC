import { get, post } from './client'

/** A file chosen on the phone (camera or file picker), not uploaded yet. */
export interface PickedFile { uri: string; name: string; size: number }

// Same types the API accepts (api/Rota.Api/Storage/DocumentService.cs); it checks the name, type, size and file signature again.
const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

/**
 * Uploads a leave document in the API's three steps: ask for a link (the API's own message when it refuses the type or size),
 * PUT the bytes straight to storage, then confirm. Returns the document id to send with the request.
 */
export async function uploadLeaveDocument(f: PickedFile): Promise<string> {
  const contentType = TYPES[f.name.split('.').pop()?.toLowerCase() ?? '']
  if (!contentType) throw new Error('Only PDF, PNG, JPG or DOCX files can be uploaded.')
  // Read the file first: the camera often reports no size, and the API needs the real one (it refuses 0 as empty).
  const body = await (await fetch(f.uri)).blob()
  const ticket = await post<{ documentId: string; uploadUrl: string; method: string; requiredHeaders: Record<string, string> }>(
    '/api/documents/upload-url', { kind: 'LeaveDocument', fileName: f.name, contentType, fileSize: body.size || f.size })
  // No Authorization header: the signed link is the credential and it goes to storage, not to the API.
  const put = await fetch(ticket.uploadUrl, { method: ticket.method, headers: ticket.requiredHeaders, body })
  if (!put.ok) throw new Error('The file could not be uploaded. Please try again.')
  await post(`/api/documents/${ticket.documentId}/complete`)
  return ticket.documentId
}

/** A short-lived link that shows a PDF or image in the browser. */
export async function documentViewUrl(id: string): Promise<string> {
  return (await get<{ downloadUrl: string }>(`/api/documents/${id}/download-url?inline=true`)).downloadUrl
}
