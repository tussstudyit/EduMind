import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CourseEntity } from '../courses/course.entity';
import { EnrollmentEntity } from '../enrollments/enrollment.entity';
import { LessonEntity } from '../lessons/lesson.entity';
import { UserEntity } from '../users/user.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { CompleteLessonDto } from './dto/complete-lesson.dto';
import { SendProgressReminderDto } from './dto/send-progress-reminder.dto';
import { ProgressEntity } from './progress.entity';

@Injectable()
export class ProgressService {
  constructor(
    @InjectRepository(ProgressEntity) private readonly progress: Repository<ProgressEntity>,
    @InjectRepository(LessonEntity) private readonly lessons: Repository<LessonEntity>,
    @InjectRepository(EnrollmentEntity) private readonly enrollments: Repository<EnrollmentEntity>,
    @InjectRepository(CourseEntity) private readonly courses: Repository<CourseEntity>,
    private readonly notifications: NotificationsService,
  ) {}

  async listProgress(user: UserEntity, studentId?: string) {
    const qb = this.progress.createQueryBuilder('prog');
    if (user.role === 'student') {
      qb.andWhere('prog.studentId = :ownId', { ownId: user.id });
    } else if (studentId) {
      qb.andWhere('prog.studentId = :studentId', { studentId });
    }
    if (user.role === 'teacher') {
      qb.andWhere('prog.courseId IN (SELECT c.id FROM courses c WHERE c."teacherId" = :teacherId)', {
        teacherId: user.id,
      });
    }
    return qb.orderBy('prog.lastStudiedAt', 'DESC').getMany();
  }

  async getProgress(user: UserEntity, studentId: string | undefined, courseId: string) {
    const targetStudentId = user.role === 'student' ? user.id : studentId;
    if (!targetStudentId) throw new NotFoundException('Cần truyền mã học viên.');
    if (user.role === 'teacher') {
      const course = await this.courses.findOneBy({ id: courseId });
      if (!course || course.teacherId !== user.id) throw new ForbiddenException('Bạn không phụ trách khóa học này.');
    }
    const existing = await this.progress.findOneBy({ studentId: targetStudentId, courseId });
    if (existing) return existing;
    return {
      id: `prog-${targetStudentId}-${courseId}`,
      studentId: targetStudentId,
      courseId,
      completedLessonIds: [],
      lastLessonId: '',
      lastStudiedAt: new Date(),
      percentCompleted: 0,
      totalMinutesStudied: 0,
    };
  }

  async accessLesson(user: UserEntity, data: CompleteLessonDto) {
    const studentId = user.id;
    const enrollment = await this.enrollments.findOneBy({ studentId, courseId: data.courseId, status: 'active' });
    if (!enrollment) throw new ForbiddenException('Bạn chưa ghi danh khóa học này.');
    const lesson = await this.lessons.findOneBy({ id: data.lessonId, courseId: data.courseId });
    if (!lesson) throw new NotFoundException('Không tìm thấy bài học thuộc khóa học này.');

    const now = new Date();
    let progress = await this.progress.findOneBy({ studentId, courseId: data.courseId });
    if (!progress) {
      progress = this.progress.create({
        studentId,
        courseId: data.courseId,
        completedLessonIds: [],
        lastLessonId: lesson.id,
        lastStudiedAt: now,
        percentCompleted: 0,
        totalMinutesStudied: 0,
      });
    } else {
      progress.lastLessonId = lesson.id;
      progress.lastStudiedAt = now;
    }
    await this.progress.save(progress);
    await this.enrollments.update({ studentId, courseId: data.courseId }, { lastAccessedAt: now });
    return progress;
  }

  async completeLesson(user: UserEntity, data: CompleteLessonDto) {
    const studentId = user.id;
    const enrollment = await this.enrollments.findOneBy({ studentId, courseId: data.courseId, status: 'active' });
    if (!enrollment) throw new ForbiddenException('Bạn chưa ghi danh khóa học này.');
    const lesson = await this.lessons.findOneBy({ id: data.lessonId, courseId: data.courseId });
    if (!lesson) throw new NotFoundException('Không tìm thấy bài học thuộc khóa học này.');
    const allLessons = await this.lessons.findBy({ courseId: data.courseId });
    const now = new Date();
    let progress = await this.progress.findOneBy({ studentId, courseId: data.courseId });
    const isNewCompletion = !progress?.completedLessonIds.includes(lesson.id);
    if (!progress) {
      progress = this.progress.create({
        studentId,
        courseId: data.courseId,
        completedLessonIds: [lesson.id],
        lastLessonId: lesson.id,
        lastStudiedAt: now,
        percentCompleted: Math.round((1 / Math.max(allLessons.length, 1)) * 100),
        totalMinutesStudied: lesson.durationMinutes,
      });
    } else {
      if (isNewCompletion) progress.completedLessonIds = [...progress.completedLessonIds, lesson.id];
      progress.lastLessonId = lesson.id;
      progress.lastStudiedAt = now;
      const validSet = new Set(progress.completedLessonIds.filter((id) => allLessons.some((l) => l.id === id)));
      progress.percentCompleted = Math.min(100, Math.round((validSet.size / Math.max(allLessons.length, 1)) * 100));
      if (isNewCompletion) progress.totalMinutesStudied += lesson.durationMinutes;
    }
    await this.progress.save(progress);
    await this.enrollments.update(
      { studentId, courseId: data.courseId },
      { progressPercent: progress.percentCompleted, lastAccessedAt: now },
    );
    return progress;
  }

  async sendProgressNotification(
    teacher: UserEntity,
    body: SendProgressReminderDto,
  ) {
    const course = await this.courses.findOneBy({ id: body.courseId });
    if (!course) throw new NotFoundException('Không tìm thấy khóa học.');
    if (teacher.role === 'teacher' && course.teacherId !== teacher.id) {
      throw new ForbiddenException('Bạn không phụ trách khóa học này.');
    }
    const enrollment = await this.enrollments.findOneBy({
      studentId: body.studentId,
      courseId: course.id,
      status: 'active',
    });
    if (!enrollment) throw new NotFoundException('Sinh viên chưa ghi danh khóa học này.');

    const allLessons = await this.lessons.findBy({ courseId: course.id });
    const prog = await this.progress.findOneBy({ studentId: body.studentId, courseId: course.id });
    const attendedLessons = prog?.completedLessonIds?.length ?? 0;
    const totalLessons = allLessons.length;
    const percentCompleted = prog?.percentCompleted ?? enrollment.progressPercent ?? 0;
    const customMessage = body.customMessage?.trim();
    const message = [
      `Giảng viên ${teacher.name} nhắc bạn tiếp tục khóa học “${course.title}”.`,
      `Tiến độ hiện tại: ${percentCompleted}% (${attendedLessons}/${totalLessons} bài học).`,
      customMessage || 'Hãy sắp xếp thời gian học và hoàn thành các bài còn lại nhé.',
    ].join(' ');

    await this.notifications.create({
      userId: body.studentId,
      title: 'Nhắc tiến độ học tập',
      message,
      type: 'info',
      link: `student_learn:${course.id}`,
    });

    return {
      sent: true,
      studentName: enrollment.studentName,
      attendedLessons,
      totalLessons,
      percentCompleted,
    };
  }
}
