import fs from 'fs/promises';

async function handleFile() {
  const filePath = './data.txt';

  try {
    await fs.writeFile(filePath, 'Xin chào, đây là nội dung mới!\n', 'utf-8');
    console.log('Ghi file thành công.');

    await fs.appendFile(filePath, 'Dòng này được thêm vào sau.\n', 'utf-8');
    console.log('Thêm nội dung thành công.');

    const content = await fs.readFile(filePath, 'utf-8');
    console.log('--- Nội dung file ---');
    console.log(content);

  } catch (error) {
    console.error('Đã xảy ra lỗi:', error.message);
  }
}

handleFile();
