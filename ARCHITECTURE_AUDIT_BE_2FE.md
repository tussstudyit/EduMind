# Rà soát luồng file: Backend → 2 Frontend

Phạm vi rà soát: `backend/`, `frontend/`, `frontend-mobile/`, `compose.yaml`. Bản đầu được rà tĩnh; phần cuối ghi lại các chỉnh sửa kiến trúc đã thực hiện sau rà soát.

## Kết luận

Khung tổng thể đã đúng hướng: Backend sở hữu nghiệp vụ và PostgreSQL; hai Frontend chỉ gọi Backend qua `/api`. Trong các controller nghiệp vụ đã rà, không thấy controller tự inject repository để truy cập database; controller chuyển yêu cầu cho service.

Tuy vậy, luồng ban đầu chưa thuần `BE → 2 FE`: một số màn hình vừa gọi Backend vừa đọc/ghi `localStorage`, còn các màn hình khác gọi `apiClient` trực tiếp. Sau khi chỉnh, hai FE vẫn có 47 tệp nguồn cùng đường dẫn và 23 tệp giao diện/hành vi khác nhau; các tệp hợp đồng và tầng gọi dữ liệu dùng chung (`apiClient`, `courseDataService`, `storageService`, `types/index.ts` và dịch vụ upload/import) hiện đồng nhất theo nội dung.

## Luồng dự kiến và luồng hiện tại

```mermaid
flowchart LR
  D[Desktop :3000] -->|/api/*| DP[Next rewrite]
  M[Mobile :3002] -->|/api/*| MP[Next rewrite]
  DP --> B[NestJS :3001]
  MP --> B
  B --> C[Controller + Guard + DTO]
  C --> S[Domain Service]
  S --> R[TypeORM Repository / Entity]
  R --> DB[(PostgreSQL)]
  S --> X[AI / OCR / mail / workflow integrations]
```

Hai Frontend không nên gọi lẫn nhau. Backend không nên gọi ngược về Frontend. Các kết nối AI, OCR, email và workflow đi từ Backend ra dịch vụ bên ngoài; Frontend chỉ nhận kết quả qua API Backend.

## Vai trò các tệp chính

| Tệp hoặc nhóm tệp | Trách nhiệm đúng |
| --- | --- |
| `compose.yaml` | Khởi chạy PostgreSQL, NestJS, desktop, mobile và dịch vụ phụ trợ; cấp URL nội bộ giữa container. |
| `backend/src/main.ts` | Khởi động NestJS, bật prefix `/api`, kiểm tra DTO và cấu hình CORS. |
| `backend/src/app.module.ts` | Ghép các module nghiệp vụ và cấu hình TypeORM/PostgreSQL. |
| `backend/src/modules/<domain>/*.controller.ts` | Khai báo route, guard, role và chuyển request vào service. |
| `backend/src/modules/<domain>/*.service.ts` | Thực hiện nghiệp vụ, kiểm tra quyền/điều kiện và truy cập repository. |
| `backend/src/modules/<domain>/*.entity.ts` | Mô tả dữ liệu lưu trong PostgreSQL. DTO trong `dto/` mô tả dữ liệu đầu vào. |
| `frontend/src/app/layout.tsx` và bản mobile tương ứng | Bọc providers và khung giao diện. |
| `frontend/src/app/page.tsx` và bản mobile tương ứng | Chọn màn hình theo vai trò/trạng thái giao diện; không nên chứa nghiệp vụ truy cập DB. |
| `src/components/{admin,student,teacher}` | Hiển thị màn hình theo actor, nhận thao tác người dùng và gọi lớp dữ liệu. |
| `src/services/apiClient.ts` | Tầng vận chuyển HTTP chung: token, JSON/FormData, lỗi và gọi `/api`. Không nên chứa UI hoặc nghiệp vụ màn hình. |
| `src/services/<domain>Service.ts` | Tầng API theo nghiệp vụ, chuyển input/output giữa component và `apiClient`. Nên là đường gọi thống nhất của component. |
| `src/services/courseFileUploadService.ts`, `libraryUploadService.ts`, `questionImportService.ts` | Luồng chuyên biệt cho tệp, thư viện và nhập câu hỏi; không nên để component tự xử lý giao vận file/API lặp lại. |
| `src/services/storageService.ts` | Hiện là kho mock/localStorage lớn. Chỉ phù hợp cho dữ liệu giao diện cục bộ hoặc mock dev; không nên là nguồn dữ liệu thật của khóa học, OCR, thông báo, cấu hình AI. |

## Danh sách component đang chạm tầng dữ liệu

Trong `frontend/src` (mobile có các tệp tương ứng; 27 tệp khác nội dung nên cần giữ đồng bộ hợp đồng):

- **Gọi `apiClient` trực tiếp:** `app/reset-password/page.tsx`; Admin: `AdminCourseList.tsx`, `AdminDashboard.tsx`, `SubjectManagement.tsx`, `SystemConfigView.tsx`, `UserManagement.tsx`; xác thực: `AuthModal.tsx`, `ProfileView.tsx`, `AuthContext.tsx`; khung: `Topbar.tsx`, `NotificationDrawer.tsx`; Student: `AITutorView.tsx`, `CourseCatalog.tsx`, `LearningRoom.tsx`, `LibraryView.tsx`, `OCRScannerView.tsx`, `QuizTaking.tsx`, `RecommendationView.tsx`, `StudentDashboard.tsx`; Teacher: `GradingCenter.tsx`, `QuizManager.tsx`, `QuizQuestionImporter.tsx`, `StudentProgressView.tsx`, `TeacherDashboard.tsx`.
- **Gọi `courseDataService`:** `TeacherCourses.tsx`, `LearningRoom.tsx`, `AITutorView.tsx`, `LibraryView.tsx`. Các tệp này có thể đồng thời dùng `apiClient` cho chức năng khác.
- **Gọi `storageService`:** `SystemConfigView.tsx`, `Topbar.tsx`, `NotificationDrawer.tsx`, `OCRScannerView.tsx`, `RecommendationView.tsx`, `TeacherCourses.tsx`, `QuizQuestionImporter.tsx`, `AuthContext.tsx`, `DevRoleSwitcher.tsx`, `LibraryView.tsx` (danh sách tài liệu đã lưu cục bộ). Cần tách rõ dữ liệu mock, dữ liệu nghiệp vụ từ BE và tùy chọn cục bộ.
- **Gọi `fetch` ngoài API client:** `LibraryView.tsx` kiểm tra URL tài liệu bằng `HEAD`; các fetch khác nằm trong `apiClient` hoặc Backend.

## Một số chuỗi gọi đang có

| Actor/chức năng | Chuỗi gọi hiện tại | Nhận xét |
| --- | --- | --- |
| Giảng viên quản lý khóa học | `TeacherCourses` → `courseDataService` → `apiClient` → `CoursesController` → `CoursesService` → repository → PostgreSQL | Gần đúng mô hình, nhưng component còn đọc `storageService.getMaterials()` để xử lý dữ liệu cũ. |
| Sinh viên xem/ghi danh khóa học | `CourseCatalog` → `apiClient` trực tiếp → `CoursesController`/`EnrollmentsController` → service → PostgreSQL | Đi vòng khác với `TeacherCourses`; nên dùng chung lớp API nghiệp vụ. |
| Phòng học | `LearningRoom` → `courseDataService` cho khóa/bài/tài liệu, nhưng gọi `apiClient` trực tiếp cho tiến độ/đánh giá/báo cáo | Một màn hình có hai kiểu đi vào Backend. |
| AI Tutor | `AITutorView` → `apiClient` → `AiTutorController` → `AiTutorService` → lớp AI → mô hình/dịch vụ AI | Backend là nơi điều phối AI; hướng đi đúng. Component vẫn gọi nhiều endpoint trực tiếp qua một client lớn. |
| Admin cấu hình AI | `SystemConfigView` → `apiClient` và nhiều nhánh `storageService` → API Backend hoặc localStorage | Rủi ro cao nhất: thao tác có thể trông như đã lưu/chạy nhưng thực tế chỉ thay đổi dữ liệu trong trình duyệt. |
| Sinh viên OCR/đề xuất | `OCRScannerView` / `RecommendationView` → `apiClient` cùng `storageService` | Có tạo/cập nhật dữ liệu local và fallback khi API lỗi; có thể làm lịch sử local khác PostgreSQL. |
| Thông báo | `Topbar` và `NotificationDrawer` đều tự tải/ghép thông báo API với localStorage | Hai nơi cùng quản lý trạng thái unread/đã đọc/xóa, dễ lệch số đếm và danh sách. Nên có một nguồn state/service chung. |

## Điểm cần xử lý để tránh gọi sai tầng

1. **Không để localStorage giả làm database khi API lỗi.** `SystemConfigView`, `OCRScannerView` và `RecommendationView` có fallback local. Với dữ liệu do Backend sở hữu, API lỗi nên hiện trạng thái lỗi và cho thử lại; chỉ lưu nháp cục bộ khi tính năng nói rõ đó là bản nháp.
2. **Thống nhất API theo domain.** `courseDataService` đang dùng ở `TeacherCourses`, `LearningRoom`, `AITutorView`, `LibraryView`, trong khi `CourseCatalog`, dashboard, `AdminCourseList` và một số màn hình khác gọi `apiClient` trực tiếp. Tạo/điều chỉnh service theo domain rồi để component gọi đúng service đó.
3. **Giữ `apiClient` làm lõi giao vận, chia phần endpoint theo domain.** Tệp hiện khoảng 1.394 dòng; nó gom xác thực, khóa học, bài học, bài kiểm tra, AI, OCR, thông báo và admin. Có thể tách `authApi`, `coursesApi`, `assessmentsApi`, `aiApi` dùng chung một `request()`; đây là chia module, không phải tạo thêm tầng gọi vòng.
4. **Giảm lệch giữa hai FE.** Hai `src` có cùng 47 đường dẫn; 27 tệp đang khác nội dung. Khác biệt giao diện là cần thiết, nhưng API client, kiểu dữ liệu và quy tắc gọi API nên dùng chung hoặc đồng bộ có kiểm soát. Hiện `apiClient.ts` và `types/index.ts` đã khác; `courseDataService.ts` thì giống nhau. Không thấy đường import trực tiếp từ FE này sang FE kia trong mã đã rà.
5. **Tách side effect không thuộc xác thực.** `AuthContext` gọi `storageService.removeDeletedTestAccount()` ngay khi khởi tạo. Hàm này xóa một nhóm khóa localStorage (không xóa dữ liệu PostgreSQL), nhưng việc dọn dữ liệu mock không nên nằm trong luồng khởi động xác thực production.
6. **Một ngoại lệ gọi mạng từ UI.** `LibraryView` dùng `fetch(..., { method: "HEAD" })` để kiểm tra URL tài liệu. Nếu đây là kiểm tra tài nguyên bên ngoài thì cần xử lý lỗi CORS/URL; nếu tài nguyên thuộc hệ thống thì chuyển kiểm tra qua Backend.
7. **Tập trung kết nối ngoài ở Backend.** Một số service (`courses`, `progress`, `submissions`, `password-reset`, `ai-engine`) tự gọi webhook/model. Đây vẫn là Backend → dịch vụ ngoài, không phải FE gọi sai tầng, nhưng logic giao vận webhook đang lặp. Thư mục `backend/src/integrations/` và `backend/src/workers/` hiện không có tệp để gom các adapter đó. Khi tiếp tục phát triển, gom HTTP/secret/timeout/retry vào adapter dịch vụ ngoài dùng chung.
8. **Theo dõi service khóa học đang phình to.** `CoursesController` chuyển request đúng vào `CoursesService`; tuy nhiên service đang xử lý CRUD khóa học cùng báo cáo, đánh giá, số liệu và thông báo, đồng thời inject repository của nhiều domain. Chưa phải bằng chứng có lỗi, nhưng nên tách các use case báo cáo/đánh giá khi chỉnh tiếp để tránh một service làm mọi việc.

## Thứ tự dọn kiến trúc đề xuất

1. Chốt Backend là nguồn dữ liệu duy nhất cho dữ liệu nghiệp vụ; bỏ fallback local im lặng khỏi các màn hình đã kết nối API.
2. Chia lớp endpoint theo domain, giữ `apiClient` chỉ làm transport và thống nhất component gọi qua service domain.
3. Chia sẻ hợp đồng API/types giữa desktop và mobile; giữ phần layout, CSS và hành vi thiết bị ở từng FE.
4. Gom gọi webhook/mô hình vào adapter tích hợp của Backend; không để FE biết chi tiết nhà cung cấp.
5. Sau mỗi domain, rà tuyến `component → API service → /api → controller → service → repository` và xử lý trùng fetch/state.

## Đã xử lý sau đợt rà soát

- **Nguồn dữ liệu:** bỏ fallback `localStorage` khỏi cấu hình AI, OCR, đề xuất học tập và thông báo ở cả hai FE. Khi Backend lỗi, màn hình báo lỗi hoặc giữ trạng thái trống; OCR không tự tạo văn bản mẫu rồi báo thành công. Tóm tắt Admin không còn hiện cấu hình AI mẫu như dữ liệu thật khi API lỗi. Việc dọn dữ liệu tài khoản test trong `AuthContext` chỉ chạy ở chế độ phát triển.
- **Đường gọi khóa học:** các màn hình danh mục khóa học, quản lý khóa học, dashboard và phòng học chuyển CRUD/đánh giá/báo cáo/lớp học qua `courseDataService`; component không gọi trực tiếp các endpoint khóa học trong `apiClient` nữa.
- **Hợp đồng hai FE:** `apiClient.ts`, `courseDataService.ts`, `storageService.ts`, dịch vụ upload/import và `types/index.ts` đã đồng nhất. Đã gỡ trường/hạn mức token còn sót ở bản mobile.
- **Kiểm tra:** `npx tsc --noEmit` chạy thành công trong `frontend` và `frontend-mobile`. Không chạy bộ kiểm thử.

### Kết luận ngắn

Luồng lõi đã là `Backend → hai FE`, không thấy dấu hiệu Frontend truy cập PostgreSQL hoặc import lẫn source của nhau. Ba việc vừa xử lý đã bỏ nguồn dữ liệu giả ở các màn hình được rà, gom endpoint khóa học vào service domain và đồng bộ hợp đồng giữa hai FE. Hai ứng dụng vẫn có source riêng; 23 tệp UI/hành vi còn khác nhau nên cần giữ giao diện riêng và tiếp tục đồng bộ các thay đổi nghiệp vụ có liên quan. Kiểm tra TypeScript đạt, chưa chạy kiểm thử động.
