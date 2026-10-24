import express from 'express';
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware to parse incoming JSON requests
app.use(express.json());

// Basic GET route
app.get('/', (req, res) => {
  res.json({msg:'Hello, World! Your Express app is running.'});
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server is listening on http://localhost:${PORT}`);
});