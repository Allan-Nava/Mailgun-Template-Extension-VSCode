import * as assert from 'assert';
import * as http from 'http';
import { AddressInfo } from 'net';
import { MailgunUtil, buildMultipartFormData } from '../../common/mailgun-util';

interface CapturedRequest {
	method: string | undefined;
	url: string | undefined;
	headers: http.IncomingHttpHeaders;
	body: Buffer;
}

function parseMultipartBody(body: Buffer, contentType: string): { [key: string]: string } {
	const match = /boundary=([^\s;]+)/.exec(contentType);
	assert.ok(match, `Expected multipart boundary in Content-Type: ${contentType}`);
	const boundary = match![1];
	const raw = body.toString('utf8');
	const parts = raw.split(`--${boundary}`);
	const fields: { [key: string]: string } = {};

	for (const part of parts) {
		if (!part || part === '--\r\n' || part === '--') {
			continue;
		}
		const headerEnd = part.indexOf('\r\n\r\n');
		if (headerEnd === -1) {
			continue;
		}
		const headerSection = part.slice(0, headerEnd);
		let value = part.slice(headerEnd + 4);
		if (value.endsWith('\r\n')) {
			value = value.slice(0, -2);
		}
		const nameMatch = /name="([^"]+)"/.exec(headerSection);
		if (nameMatch) {
			fields[nameMatch[1]] = value;
		}
	}
	return fields;
}

function startMockServer(
	statusCode: number,
	responseBody: unknown
): Promise<{ server: http.Server; baseUrl: string; requests: CapturedRequest[] }> {
	const requests: CapturedRequest[] = [];
	const server = http.createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => chunks.push(chunk));
		req.on('end', () => {
			requests.push({
				method: req.method,
				url: req.url,
				headers: req.headers,
				body: Buffer.concat(chunks)
			});
			res.writeHead(statusCode, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(responseBody));
		});
	});

	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => {
			const addr = server.address() as AddressInfo;
			resolve({
				server,
				baseUrl: `http://127.0.0.1:${addr.port}/v3`,
				requests
			});
		});
	});
}

suite('MailgunUtil Test Suite', () => {
	test('constructor validates domain and apiKey', () => {
		assert.throws(() => new MailgunUtil('', 'key-123'), /domain/);
		assert.throws(() => new MailgunUtil('   ', 'key-123'), /domain/);
		assert.throws(() => new MailgunUtil('mg.example.com', ''), /apiKey/);
		assert.throws(() => new MailgunUtil('mg.example.com', '   '), /apiKey/);

		const util = new MailgunUtil(' mg.example.com ', ' key-123 ', 'https://api.eu.mailgun.net/v3/');
		assert.strictEqual(util.domain, 'mg.example.com');
		assert.strictEqual(util.apiKey, 'key-123');
		assert.strictEqual(util.baseUrl, 'https://api.eu.mailgun.net/v3');
	});

	test('buildMultipartFormData formats RFC 7578 fields with UTF-8 content', () => {
		const html = '<html><body><h1>Ciao {{name}} — €10</h1></body></html>';
		const buffer = buildMultipartFormData(
			{
				name: 'welcome',
				description: 'template description',
				template: html
			},
			'testboundary123'
		);

		const parsed = parseMultipartBody(buffer, 'multipart/form-data; boundary=testboundary123');
		assert.deepStrictEqual(parsed, {
			name: 'welcome',
			description: 'template description',
			template: html
		});
	});

	test('uploadTemplate sends POST multipart/form-data with basic auth and returns safe result', async () => {
		const expectedResponse = {
			message: 'template has been stored',
			template: { name: 'welcome', description: 'template description' }
		};
		const { server, baseUrl, requests } = await startMockServer(200, expectedResponse);

		try {
			const util = new MailgunUtil('mg.example.com', 'super-secret-api-key', baseUrl);
			const html = '<html>\n<body>Hello {{user}} — café</body>\n</html>';
			const result = await util.uploadTemplate(html, 'welcome');

			assert.strictEqual(result.status, 200);
			assert.deepStrictEqual(result.data, expectedResponse);

			const serialized = JSON.stringify(result);
			assert.strictEqual(serialized.indexOf('super-secret-api-key'), -1);

			assert.strictEqual(requests.length, 1);
			const req = requests[0];
			assert.strictEqual(req.method, 'POST');
			assert.strictEqual(req.url, '/v3/mg.example.com/templates');

			const expectedAuth = `Basic ${Buffer.from('api:super-secret-api-key').toString('base64')}`;
			assert.strictEqual(req.headers.authorization, expectedAuth);

			const contentType = String(req.headers['content-type'] || '');
			assert.ok(contentType.indexOf('multipart/form-data; boundary=') === 0);

			const fields = parseMultipartBody(req.body, contentType);
			assert.deepStrictEqual(fields, {
				name: 'welcome',
				description: 'template description',
				template: html
			});
		} finally {
			server.close();
		}
	});

	test('uploadTemplate omits template field when content is empty', async () => {
		const { server, baseUrl, requests } = await startMockServer(200, {
			message: 'template has been stored'
		});

		try {
			const util = new MailgunUtil('mg.example.com', 'key-123', baseUrl);
			const result = await util.uploadTemplate('', 'empty-template', 'custom description');

			assert.strictEqual(result.status, 200);
			const contentType = String(requests[0].headers['content-type'] || '');
			const fields = parseMultipartBody(requests[0].body, contentType);
			assert.deepStrictEqual(fields, {
				name: 'empty-template',
				description: 'custom description'
			});
		} finally {
			server.close();
		}
	});

	test('uploadTemplate returns status and data on HTTP error without leaking apiKey', async () => {
		const { server, baseUrl } = await startMockServer(400, {
			message: 'template already exists'
		});

		try {
			const util = new MailgunUtil('mg.example.com', 'secret-key-xyz', baseUrl);
			const result = await util.uploadTemplate('<p>hi</p>', 'welcome');

			assert.strictEqual(result.status, 400);
			assert.deepStrictEqual(result.data, { message: 'template already exists' });
			assert.ok(result.message);

			const serialized = JSON.stringify(result);
			assert.strictEqual(serialized.indexOf('secret-key-xyz'), -1);
		} finally {
			server.close();
		}
	});

	test('uploadTemplate returns status 0 on network error and rejects empty templateName', async () => {
		const util = new MailgunUtil('mg.example.com', 'key-123', 'http://127.0.0.1:1/v3');
		const netResult = await util.uploadTemplate('<p>hi</p>', 'welcome');
		assert.strictEqual(netResult.status, 0);
		assert.strictEqual(netResult.data, undefined);
		assert.ok(netResult.message);

		let threw = false;
		try {
			await util.uploadTemplate('<p>hi</p>', '   ');
		} catch (err) {
			threw = true;
		}
		assert.strictEqual(threw, true);
	});
});
