# Triển khai VMU Map

## Các thư mục đưa lên GitHub

```text
public/             index.html, admin.html và config.json
  js/               Logic tìm đường, kết nối Supabase, quản trị và định vị
  css/              Giao diện bản đồ và quản trị
  assets/           Logo VMU
scripts/            Build website và đóng gói mã nguồn
tests/              Kiểm thử với đồ thị giả lập, không chứa bản đồ trường
database/           schema.sql: cấu trúc bảng và chính sách RLS
docs/               Hướng dẫn triển khai
package.json        Lệnh chạy và các thư viện
package-lock.json   Phiên bản thư viện cố định
start-local.cmd     Chạy trên Windows
vercel.json         Cấu hình build, output và HTTP headers
.env.example        Mẫu cấu hình không chứa khóa thực
.gitignore          Loại tệp riêng và thư mục sinh tự động
.vercelignore       Loại dữ liệu local khi triển khai bằng Vercel CLI
```

Website đọc bản đồ từ bản ghi `campus` trong bảng `map_settings` của Supabase. Repository và bản build không chứa dữ liệu địa điểm, mạng đường hay bản chụp OSM. Ảnh nền đường phố và vệ tinh được tải từ OpenStreetMap và Esri.

`local-backup/` giữ dữ liệu cũ, nguồn OSM và báo cáo trên máy này. Thư mục đó được bỏ qua khi dùng Git và khi đóng gói. Không tải thủ công thư mục này lên GitHub. `node_modules/`, `dist/`, `artifacts/`, `.qa/`, `.env.local` cũng không tải lên.

## Chạy local

Yêu cầu Node.js 22 trở lên. Sao chép `.env.example` thành `.env.local`, điền `SUPABASE_URL` và `SUPABASE_PUBLISHABLE_KEY`, sau đó:

```sh
npm ci
npm test
npm run build
npm run dev
```

Bản đồ: http://127.0.0.1:5173/ ; quản trị: http://127.0.0.1:5173/admin.html.
Build kiểm tra cấu hình và tạo lại `dist/` để không giữ dữ liệu của bản build cũ.

## Supabase và nhập dữ liệu lần đầu

Với dự án Supabase mới, chạy `database/schema.sql` một lần trong SQL Editor; tạo tài khoản trong Authentication → Users và thêm UUID tài khoản vào `admin_users` theo lệnh mẫu ở cuối tệp. Với dự án đã cấu hình thì không chạy lại schema.

Nếu bảng `map_settings` chưa có bản ghi `campus`, đăng nhập trang quản trị → Nhập JSON → chọn `local-backup/map/campus.json` trên máy này → Lưu trực tuyến. Sau khi lưu, tải lại trang bản đồ. Với máy khác, dùng tệp xuất JSON từ quản trị hoặc bản sao lưu riêng của bạn. Tệp dữ liệu chỉ dùng để nhập vào Supabase, không đưa vào repository.

Người xem được đọc bản đồ. Chỉ tài khoản có trong `admin_users` được ghi dữ liệu theo RLS. Phiên đăng nhập quản trị giữ trong bộ nhớ, cần đăng nhập lại khi tải trang hoặc hết hạn. Chỉ dùng publishable key trên frontend; không dùng secret key, service-role key hoặc mật khẩu cơ sở dữ liệu.

Nếu mất kết nối hoặc Supabase chưa có dữ liệu, website hiển thị thông báo; không dùng bản đồ dự phòng trong mã nguồn.

## Cập nhật trực tiếp và giải thích A star

Chạy `database/enable-realtime.sql` để đưa `public.map_settings` vào publication
`supabase_realtime`. Script có thể chạy lại. Giữ nguyên RLS; khách chỉ đọc,
quản trị viên có trong `admin_users` mới ghi được bản đồ. Không bật Realtime
cho bảng tài khoản quản trị.

Frontend dùng Supabase JavaScript SDK được cố định phiên bản trong package-lock.
Build chép SDK vào `dist/vendor/supabase.js`, không cần CDN cho SDK. Kênh
WebSocket chỉ theo dõi bản ghi `campus`. Khi có sự kiện, ứng dụng đọc lại dữ
liệu qua API, kiểm tra dữ liệu rồi cập nhật giao diện. Các trang đang xem tuyến
tự tính lại A* và Dijkstra; giữ lớp nền, khung nhìn và điểm đã chọn nếu còn hợp lệ.
Quản trị đang sửa bản nháp chỉ nhận cảnh báo có bản mới, không mất bản nháp.

Mỗi 30 giây ứng dụng kiểm tra `updated_at` để bù sự kiện bị lỡ. Khi kết nối
Realtime khôi phục hoặc người dùng trở lại tab, ứng dụng cũng kiểm tra lại.
Chỉ tải toàn bộ bản đồ khi revision thay đổi. Trạng thái kết nối được hiển thị
trên trang; dữ liệu chỉ có thể cập nhật khi thiết bị có kết nối.

Sau khi tìm tuyến, chọn “Xem A* chọn đường và các giá trị g h f”. Trên bản đồ,
nút vàng và các nút chờ được gắn nhãn g, h, f theo từng bước; các nút đã xét
có thể xem giá trị khi trỏ vào. Thẻ trên bản đồ cho phép chạy, tạm dừng, từng
bước và nhảy đến kết quả. Phần “Vì sao chọn tuyến này” nêu tổng trọng số,
quy tắc chọn f nhỏ nhất và kết quả Dijkstra trên cùng trạng thái đường.

## BFS và la bàn

Chọn thuật toán BFS để tìm tuyến có số cạnh ít nhất. BFS dùng hàng đợi FIFO,
đánh dấu khi thêm nút vào hàng và tôn trọng chiều đường, đường đóng. Độ dài
theo mét vẫn được cộng từ trọng số để hiển thị và so sánh với A*, nhưng không
quyết định thứ tự duyệt. Mô phỏng BFS hiển thị độ sâu, hàng đợi và khoảng cách;
g, h, f chỉ được hiển thị khi chạy A*.

Hoạt ảnh giữ lại marker và cạnh đã vẽ, chỉ đổi trạng thái cần thiết. Con trỏ
di chuyển theo cạnh từ nút cha tới nút đang xét bằng requestAnimationFrame;
thay đổi tuyến hoặc đóng mô phỏng sẽ hủy hoạt ảnh cũ. Chế độ giảm chuyển động
của hệ điều hành tắt nội suy và hiệu ứng vẽ cạnh.

La bàn giữ hướng Bắc ở phía trên vì bản đồ Leaflet không xoay. Kim xanh là
phương vị của đoạn đang xét trong mô phỏng, không phải cảm biến hướng thiết bị.

## GitHub và Vercel

Giải nén `artifacts/VMU-Map-source.zip` và tải **nội dung bên trong** lên repository riêng tư `vmu-map`. `package.json` và `vercel.json` phải nằm ở gốc repository.

Trong Vercel, Import Git Repository và cấu hình:

| Mục              | Giá trị        |
| ---------------- | -------------- |
| Framework Preset | Other          |
| Root Directory   | Gốc repository |
| Install Command  | npm ci         |
| Build Command    | npm run build  |
| Output Directory | dist           |
| Node.js          | 22 trở lên     |

Trước khi Deploy, thêm hai Environment Variables `SUPABASE_URL` và `SUPABASE_PUBLISHABLE_KEY` với giá trị từ `.env.local`; áp dụng cho Production và Preview. Nếu thay đổi biến, triển khai lại để tạo `config.json` mới.

Sau triển khai, kiểm tra trang bản đồ, tìm đường và `/admin.html`. Dữ liệu đã lưu ở Supabase dùng chung giữa local và Vercel; không cần tải JSON lên Vercel.


## Sửa bản triển khai chỉ hiện Not found

Cập nhật gói mã nguồn mới: máy chủ local nằm trong scripts/serve-local.mjs,
không còn server.mjs ở gốc. Xóa server.mjs cũ khỏi repository nếu đang còn.
vercel.json đặt framework = null để chọn website tĩnh và ánh xạ / tới index.html.

Trong Vercel → Project → Settings → Build and Deployment: Framework Preset Other,
Root Directory là thư mục chứa package.json và vercel.json; Install npm ci,
Build npm run build, Output dist. Trong Environment Variables, thêm SUPABASE_URL
và SUPABASE_PUBLISHABLE_KEY cho Production và Preview. Sau đó triển khai commit
mới. Chỉ Redeploy commit cũ không cập nhật mã nguồn vừa sửa.

Sau triển khai, / và /index.html phải trả giao diện bản đồ; /admin.html phải mở
quản trị; /config.json phải có URL và publishable key, không phải chuỗi trống.
Không đưa secret key vào cấu hình. Nếu hiện thông báo chưa có bản đồ trên
Supabase, đăng nhập quản trị và nhập JSON từ bản sao lưu riêng.
