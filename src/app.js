// require('dotenv').config();
// const express = require('express');
// const app = express();
// app.use(express.json());

// // Routes
// app.use('/api/users', require('./routes/user.routes'));
// app.use('/api/csv', require('./routes/csv.routes'));
// app.use('/api/imports', require('./routes/import.routes'));


// // Health check
// app.get('/', (req, res) => {
//   res.send('API is running...23');
// });



// const PORT = process.env.PORT || 3000;
// app.listen(PORT, () => {
//   console.log(`Server running on port ${PORT}`);
// });



require('dotenv').config();
const path = require('path');
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./config/swagger');

const app = express();
app.use(express.json());

// Static uploads
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// API Documentation (Swagger UI & OpenAPI JSON)
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/api-docs.json', (_req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(swaggerSpec);
});

// Routes
app.use('/api/users', require('./routes/user.routes'));
app.use('/api/csv', require('./routes/csv.routes'));
app.use('/api/imports', require('./routes/import.routes'));

app.get('/', (_req, res) => {
  res.send('API is running... Docs available at /api-docs');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Swagger docs available at http://localhost:${PORT}/api-docs`);
});
