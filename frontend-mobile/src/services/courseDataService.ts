import { apiClient } from "@/services/apiClient";
import { Course, Enrollment, Lesson, Material, Subject, User, UserRole } from "@/types";

type CourseInput = Partial<Course> & Pick<Course, "title" | "subjectId" | "teacherId">;
type LessonInput = Partial<Lesson> & Pick<Lesson, "courseId" | "title">;

export const courseDataService = {
  isUsingRemoteData(): boolean {
    return true;
  },

  async getCourses(_role?: UserRole, _teacherId?: string): Promise<Course[]> {
    return apiClient.getCourses();
  },

  getCourse(courseId: string): Promise<Course> {
    return apiClient.getCourse(courseId);
  },

  updateCourse(courseId: string, data: Parameters<typeof apiClient.updateCourse>[1]): Promise<Course> {
    return apiClient.updateCourse(courseId, data);
  },

  getCourseReports(courseId?: string) {
    return apiClient.getCourseReports(courseId);
  },

  submitCourseReport(courseId: string, data: Parameters<typeof apiClient.submitCourseReport>[1]) {
    return apiClient.submitCourseReport(courseId, data);
  },

  moderateCourseReport(reportId: string, data: Parameters<typeof apiClient.moderateCourseReport>[1]) {
    return apiClient.moderateCourseReport(reportId, data);
  },

  getTeacherDirectory(): Promise<User[]> {
    return apiClient.getTeacherDirectory();
  },

  getTeacherReviews(teacherId?: string, courseId?: string) {
    return apiClient.getTeacherReviews(teacherId, courseId);
  },

  submitTeacherReview(data: Parameters<typeof apiClient.submitTeacherReview>[0]) {
    return apiClient.submitTeacherReview(data);
  },

  async getSubjects(includeHidden = false): Promise<Subject[]> {
    return apiClient.getSubjects(includeHidden);
  },

  saveCourse(course: CourseInput): Promise<Course> {
    if (course.id) {
      return apiClient.updateCourse(course.id, {
        subjectId: course.subjectId,
        subjectName: course.subjectName,
        title: course.title,
        description: course.description,
        thumbnail: course.thumbnail,
        level: course.level,
        status: course.status,
        tone: course.tone,
        badgeMark: course.badgeMark,
        durationHours: course.durationHours,
      });
    }
    return apiClient.createCourse({
      title: course.title,
      subjectId: course.subjectId,
      subjectName: course.subjectName,
      teacherId: course.teacherId,
      teacherName: course.teacherName,
      description: course.description,
      thumbnail: course.thumbnail,
      level: course.level,
      status: course.status,
      tone: course.tone,
      badgeMark: course.badgeMark,
      durationHours: course.durationHours,
    });
  },

  deleteCourse(courseId: string): Promise<unknown> {
    return apiClient.deleteCourse(courseId);
  },

  async getLessons(courseId: string): Promise<Lesson[]> {
    return apiClient.getLessons(courseId);
  },

  saveLesson(lesson: LessonInput): Promise<Lesson> {
    const resolvedStatus = lesson.status ?? (lesson.isPublished === false ? "draft" : "published");
    if (lesson.id) {
      return apiClient.updateLesson(lesson.id, {
        courseId: lesson.courseId,
        title: lesson.title,
        description: lesson.description,
        order: lesson.order,
        durationMinutes: lesson.durationMinutes,
        videoUrl: lesson.videoUrl,
        contentMarkdown: lesson.contentMarkdown,
        status: resolvedStatus,
        isPublished: resolvedStatus === "published",
      });
    }
    return apiClient.createLesson({
      courseId: lesson.courseId,
      title: lesson.title,
      description: lesson.description,
      order: lesson.order,
      durationMinutes: lesson.durationMinutes,
      videoUrl: lesson.videoUrl,
      contentMarkdown: lesson.contentMarkdown,
      status: resolvedStatus,
      isPublished: resolvedStatus === "published",
    });
  },

  deleteLesson(lessonId: string): Promise<unknown> {
    return apiClient.deleteLesson(lessonId);
  },

  async reorderLesson(courseId: string, lessonId: string, direction: "up" | "down"): Promise<Lesson[]> {
    return apiClient.reorderLesson(courseId, lessonId, direction);
  },

  async getMaterials(courseId?: string, lessonId?: string): Promise<Material[]> {
    return apiClient.getMaterials(courseId, lessonId);
  },

  saveMaterial(
    mat: Partial<Material> & { courseId: string; lessonId: string; title: string; fileUrl: string },
    isUpdate = false,
  ): Promise<Material> {
    if (isUpdate && mat.id) {
      return apiClient.updateMaterial(mat.id, {
        courseId: mat.courseId,
        lessonId: mat.lessonId,
        title: mat.title,
        description: mat.description,
        fileType: mat.fileType,
        fileUrl: mat.fileUrl,
        fileSize: mat.fileSize,
      });
    }
    return apiClient.createMaterial({
      id: mat.id,
      courseId: mat.courseId,
      lessonId: mat.lessonId,
      title: mat.title,
      description: mat.description,
      fileType: mat.fileType,
      fileUrl: mat.fileUrl,
      fileSize: mat.fileSize,
    });
  },

  deleteMaterial(materialId: string): Promise<unknown> {
    return apiClient.deleteMaterial(materialId);
  },

  async getEnrollments(role: UserRole, userId?: string, courseId?: string): Promise<Enrollment[]> {
    return apiClient.getEnrollments(role === "student" ? userId : undefined, courseId);
  },

  enrollCourse(courseId: string, _student?: User): Promise<Enrollment> {
    return apiClient.enrollCourse(courseId);
  },

  dropCourse(courseId: string, _studentId?: string): Promise<Enrollment> {
    return apiClient.dropCourse(courseId);
  },
};
