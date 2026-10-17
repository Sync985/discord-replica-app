const mongoose = require('mongoose');

// Connect to the database
mongoose.connect('mongodb://localhost:27017/my_database')
  .then(() => console.log('Connected to MongoDB successfully!'))
  .catch(err => console.error('MongoDB connection error:', err));

// Define a simple schema and model
const UserSchema = new mongoose.Schema({ name: String, age: Number });
const User = mongoose.model('User', UserSchema);

// Example: Create a new user
async function createUser() {
  const newUser = new User({ name: 'Alice', age: 28 });
  await newUser.save();
  console.log('User saved!');
}