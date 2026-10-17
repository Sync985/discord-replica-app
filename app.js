const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware to parse incoming JSON requests
app.use(express.json());

// Basic GET route
app.get('/', (req, res) => {
  res.send('Hello, World! Your Express app is running.');
});

// Example API route (GET)
app.get('/api/users', (req, res) => {
  const sampleUsers = [
    { id: 1, name: 'Alice' },
    { id: 2, name: 'Bob' }
  ];
  res.json(sampleUsers);
});

// Example API route (POST)
app.post('/api/users', (req, res) => {
  const newUser = req.body;
  // In a real app, you would save this to the database here
  console.log('Received new user:', newUser);
  res.status(201).json({ message: 'User created successfully', user: newUser });
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server is listening on http://localhost:${PORT}`);
});