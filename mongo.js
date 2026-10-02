const { MongoClient } = require('mongodb');

// URI kết nối (thay đổi nếu cần)
const uri = 'mongodb://localhost:27017';

const client = new MongoClient(uri);

async function run() {
  try {
    // Kết nối đến server
    await client.connect();
    console.log('Kết nối thành công tới máy chủ MongoDB!');

    // Chọn cơ sở dữ liệu và bộ sưu tập (collection)
    const db = client.db('myDatabase');
    const collection = db.collection('myCollection');

    // Thêm một tài liệu (document) mới
    const insertResult = await collection.insertOne({
      name: 'Gemini',
      role: 'Trợ lý AI',
      createdAt: new Date()
    });
    console.log('Đã chèn tài liệu với ID:', insertResult.insertedId);

    // Tìm kiếm tài liệu vừa thêm
    const findResult = await collection.findOne({ _id: insertResult.insertedId });
    console.log('Tìm thấy tài liệu:', findResult);

  } catch (error) {
    console.error('Đã xảy ra lỗi:', error);
  } finally {
    // Đảm bảo đóng kết nối khi hoàn tất
    await client.close();
    console.log('Đã đóng kết nối');
  }
}

run().catch(console.dir);
