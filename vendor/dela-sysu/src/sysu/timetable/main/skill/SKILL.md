---
name: sysu-timetable
description: 查询用户已经导入的中大课表，了解上课时间、地点和任课教师。
---

用 `dela query_lessons` 查询指定时间区间内的课程。按北京时间理解用户给出的上课日期，把范围换算为 UTC 后传给 `rangeStart` 和 `rangeEnd`。结果只反映已导入的课表，遇到空结果时不能据此确认学校没有安排课程。
