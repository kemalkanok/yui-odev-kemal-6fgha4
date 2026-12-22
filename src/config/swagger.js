const swaggerJsdoc = require('swagger-jsdoc');

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'High-Volume Customer Data Transfer & Processing API',
      version: '1.0.0',
      description:
        'RESTful API for asynchronous CSV customer ingestion, validation, BullMQ background processing, job tracking, and error reporting.',
    },
    servers: [
      {
        url: 'http://localhost:3000',
        description: 'Local Docker Server',
      },
    ],
    components: {
      schemas: {
        ImportJob: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            fileName: { type: 'string', example: 'musteri_aktarim_10000.csv' },
            uploadedAt: { type: 'string', format: 'date-time' },
            startedAt: { type: 'string', format: 'date-time', nullable: true },
            finishedAt: { type: 'string', format: 'date-time', nullable: true },
            status: {
              type: 'string',
              enum: ['Pending', 'Processing', 'Completed', 'Partially_Completed', 'Failed'],
            },
            totalRows: { type: 'integer', example: 10000 },
            processedRows: { type: 'integer', example: 10000 },
            successRows: { type: 'integer', example: 9580 },
            failedRows: { type: 'integer', example: 416 },
            duplicateRows: { type: 'integer', example: 4 },
            errorMessage: { type: 'string', nullable: true },
            progressPercent: { type: 'number', example: 100 },
          },
        },
        ImportError: {
          type: 'object',
          properties: {
            id: { type: 'integer', example: 1 },
            jobId: { type: 'string', format: 'uuid' },
            rowNumber: { type: 'integer', example: 38 },
            reason: { type: 'string', example: 'Geçersiz T.C. Kimlik Numarası' },
            rawData: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        User: {
          type: 'object',
          properties: {
            id: { type: 'integer', example: 1 },
            email: { type: 'string', format: 'email', example: 'alice@example.com' },
            name: { type: 'string', example: 'Alice', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            error: { type: 'string' },
          },
        },
      },
    },
    paths: {
      '/api/imports': {
        post: {
          tags: ['CSV Imports'],
          summary: 'Upload CSV file and enqueue background import job',
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['file'],
                  properties: {
                    file: { type: 'string', format: 'binary' },
                  },
                },
              },
            },
          },
          responses: {
            202: {
              description: 'CSV accepted and queued',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      jobId: { type: 'string', format: 'uuid' },
                      status: { type: 'string', example: 'Pending' },
                      uploadedAt: { type: 'string', format: 'date-time' },
                    },
                  },
                },
              },
            },
            400: {
              description: 'Invalid file format or size',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
            },
          },
        },
        get: {
          tags: ['CSV Imports'],
          summary: 'List import jobs with pagination',
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } },
          ],
          responses: {
            200: {
              description: 'Paginated list of import jobs',
            },
          },
        },
      },
      '/api/imports/{id}': {
        get: {
          tags: ['CSV Imports'],
          summary: 'Get import job status and progress',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            200: {
              description: 'Import job status',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ImportJob' } } },
            },
            404: { description: 'Job not found' },
          },
        },
      },
      '/api/imports/{id}/errors': {
        get: {
          tags: ['CSV Imports'],
          summary: 'List validation and duplicate errors for an import job',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
          ],
          responses: {
            200: {
              description: 'Paginated list of row errors',
            },
          },
        },
      },
      '/api/imports/{id}/errors/csv': {
        get: {
          tags: ['CSV Imports'],
          summary: 'Download import job error report as CSV',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          ],
          responses: {
            200: {
              description: 'CSV file download',
              content: { 'text/csv': { schema: { type: 'string' } } },
            },
            404: { description: 'Job not found' },
          },
        },
      },
      '/api/users': {
        post: {
          tags: ['Users'],
          summary: 'Create a user',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    name: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            201: {
              description: 'Created user',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
            },
          },
        },
        get: {
          tags: ['Users'],
          summary: 'List all users',
          responses: {
            200: {
              description: 'Array of users',
              content: {
                'application/json': {
                  schema: { type: 'array', items: { $ref: '#/components/schemas/User' } },
                },
              },
            },
          },
        },
      },
      '/api/users/{id}': {
        get: {
          tags: ['Users'],
          summary: 'Get user by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: {
            200: {
              description: 'User object',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
            },
            404: { description: 'User not found' },
          },
        },
      },
    },
  },
  apis: [],
};

const swaggerSpec = swaggerJsdoc(options);

module.exports = swaggerSpec;
