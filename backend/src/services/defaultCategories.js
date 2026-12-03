export const DEFAULT_CATEGORIES = [
  { name: "Lương", type: "income" },
  { name: "Thưởng", type: "income" },
  { name: "Làm thêm", type: "income" },
  { name: "Kinh doanh", type: "income" },
  { name: "Hoa hồng", type: "income" },
  { name: "Đầu tư", type: "income" },
  { name: "Tiền được tặng", type: "income" },
  { name: "Thu nhập khác", type: "income" },
  { name: "Ăn uống", type: "expense" },
  { name: "Di chuyển", type: "expense" },
  { name: "Nhà ở", type: "expense" },
  { name: "Điện, nước, Internet", type: "expense" },
  { name: "Mua sắm", type: "expense" },
  { name: "Học tập", type: "expense" },
  { name: "Sức khỏe", type: "expense" },
  { name: "Giải trí", type: "expense" },
  { name: "Hóa đơn và dịch vụ", type: "expense" },
  { name: "Gia đình", type: "expense" },
  { name: "Tiết kiệm", type: "expense" },
  { name: "Chi tiêu khác", type: "expense" },
];

export const CATEGORY_SCOPE = `(
  c.user_id=? OR (
    c.user_id IS NULL AND c.is_default=TRUE
    AND NOT EXISTS (
      SELECT 1 FROM categories own
      WHERE own.user_id=? AND own.type=c.type
        AND LOWER(own.name)=LOWER(c.name)
    )
  )
)`;

export async function ensureDefaultCategories(pool) {
  const lockName = "so_thu_chi_default_categories_v1";
  const connection = await pool.getConnection();
  let lockAcquired = false;
  try {
    const [lockRows] = await connection.query(
      "SELECT GET_LOCK(?,10) AS acquired",
      [lockName],
    );
    lockAcquired = Number(lockRows[0]?.acquired) === 1;
    if (!lockAcquired)
      throw new Error("Không lấy được khóa khởi tạo danh mục mặc định.");
    for (const category of DEFAULT_CATEGORIES) {
      await connection.query(
        `INSERT INTO categories(user_id,name,type,is_default)
         SELECT NULL,?,?,TRUE FROM DUAL
         WHERE NOT EXISTS (
           SELECT 1 FROM categories
           WHERE user_id IS NULL AND type=? AND LOWER(name)=LOWER(?)
         )`,
        [category.name, category.type, category.type, category.name],
      );
    }
  } finally {
    try {
      if (lockAcquired)
        await connection.query("SELECT RELEASE_LOCK(?)", [lockName]);
    } finally {
      connection.release();
    }
  }
}
