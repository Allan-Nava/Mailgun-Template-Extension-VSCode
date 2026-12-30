/*---------------------------------------------------------
 * Mailgun Upload Template VSCode
 *
 * mailgun-util.ts
 * Created  14/05/2020.
 * Updated  29/08/2020.
 * Author   Allan Nava.
 * Created by Allan Nava.
 * Copyright (C) Allan Nava. All rights reserved.
 *--------------------------------------------------------*/
///
import * as crypto from 'crypto';
import { Api } from "./api";
///
export interface UploadTemplateResult {
  status: number;
  data: unknown;
  message?: string;
}

/**
 * Builds a RFC 7578 multipart/form-data body buffer for Mailgun API requests.
 */
export function buildMultipartFormData(
  fields: { [key: string]: string },
  boundary: string
): Buffer {
  const chunks: Buffer[] = [];
  for (const key of Object.keys(fields)) {
    const safeKey = key.replace(/["\r\n]/g, '');
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${safeKey}"\r\n\r\n`,
        'utf8'
      ),
      Buffer.from(fields[key], 'utf8'),
      Buffer.from('\r\n', 'utf8')
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(chunks);
}

///
export class MailgunUtil {
  domain: string;
  apiKey: string;
  baseUrl: string;
  requests: Api;
  ///
  constructor(
    domain: string,
    apiKey: string,
    baseUrl: string = 'https://api.mailgun.net/v3'
  ) {
    if (!domain || !domain.trim()) {
      throw new Error('domain value must be defined!');
    }
    if (!apiKey || !apiKey.trim()) {
      throw new Error('apiKey value must be defined!');
    }
    this.domain = domain.trim();
    this.apiKey = apiKey.trim();
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.requests = new Api();
  }
  ///
  async uploadTemplate(
    content: string,
    templateName: string,
    description: string = 'template description'
  ): Promise<UploadTemplateResult> {
    if (!templateName || !templateName.trim()) {
      throw new Error('templateName value must be defined!');
    }

    const fields: { [key: string]: string } = {
      name: templateName.trim(),
      description: description
    };
    if (content !== undefined && content !== null && content !== '') {
      fields.template = content;
    }

    let boundary = `----MailgunTemplateBoundary${crypto.randomBytes(16).toString('hex')}`;
    const fieldValues = Object.keys(fields).map((k) => fields[k]);
    while (fieldValues.some((v) => v.indexOf(boundary) !== -1)) {
      boundary = `----MailgunTemplateBoundary${crypto.randomBytes(16).toString('hex')}`;
    }

    const body = buildMultipartFormData(fields, boundary);
    const config = {
      auth: {
        username: 'api',
        password: this.apiKey
      },
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length
      }
    };

    const url = `${this.baseUrl}/${encodeURIComponent(this.domain)}/templates`;
    try {
      const response = await this.requests.post<unknown, Buffer>(
        url,
        body,
        config
      );
      return {
        status: response.status,
        data: response.data
      };
    } catch (error) {
      const status =
        error &&
        error.response &&
        typeof error.response.status === 'number'
          ? error.response.status
          : 0;
      const data = error && error.response ? error.response.data : undefined;
      const message =
        error && error.message ? String(error.message) : 'Unknown error';
      return {
        status,
        data,
        message
      };
    }
  }
}
///