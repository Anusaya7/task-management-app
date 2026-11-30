import { NextResponse } from 'next/server'
import connectToDatabase from '@/lib/mongodb'
import Project from '@/models/Project'
import Task from '@/models/Task'
import DailyEntry from '@/models/DailyEntry'
import Flag from '@/models/Flag'
import Notification from '@/models/Notification'
import Reminder from '@/models/Reminder'
import TaskHistory from '@/models/TaskHistory'
import TaskAssignmentHistory from '@/models/TaskAssignmentHistory'
import PrivateRating from '@/models/PrivateRating'
import Employee from '@/models/Employee'
import { getAuthUser, getTodayKolkata } from '@/lib/auth'
import { isOngoingProjectStatus, persistProjectStatus, serializeProject } from '@/lib/projectStatus'

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await connectToDatabase()
    const project = await Project.findById(params.id)
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    if (user.role !== 'Director') {
      if (!isOngoingProjectStatus(project.status)) {
        return NextResponse.json({ error: 'Forbidden: Only ongoing projects are visible to non-Director users' }, { status: 403 })
      }
      const projectIdStr = project._id.toString()
      if (user.role === 'Project Head') {
        if (!(user.assignedProjects || []).includes(projectIdStr)) {
          return NextResponse.json({ error: 'Forbidden: Project outside assigned scope' }, { status: 403 })
        }
      } else {
        const hasAssignedTask = await Task.exists({ projectId: projectIdStr, assignedEmployeeIds: user._id.toString() })
        if (!hasAssignedTask && !(user.assignedProjects || []).includes(projectIdStr)) {
          return NextResponse.json({ error: 'Forbidden: Project outside assigned scope' }, { status: 403 })
        }
      }
    }

    return NextResponse.json(serializeProject(project))
  } catch (error: any) {
    console.error('Project GET by ID error:', error)
    return NextResponse.json({ error: 'Failed to fetch project' }, { status: 500 })
  }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (user.role !== 'Director') {
      return NextResponse.json({ error: 'Forbidden: Only the Director can edit projects' }, { status: 403 })
    }

    await connectToDatabase()
    const body = await req.json()
    const project = await Project.findById(params.id)
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    const previousProjectName = project.projectName
    if (body.projectName) project.projectName = body.projectName.trim()
    if (body.projectNumber) {
      const nextNumber = String(body.projectNumber).trim()
      // Keep project numbers unique, but allow saving without changing the current number.
      const duplicate = await Project.findOne({
        projectNumber: nextNumber,
        _id: { $ne: project._id }
      }).select('_id')
      if (duplicate) {
        return NextResponse.json({ error: `Project Number '${nextNumber}' is already used by another project.` }, { status: 409 })
      }
      project.projectNumber = nextNumber
    }
    if (body.location !== undefined) project.location = body.location.trim()
    if (body.description) project.description = body.description.trim()
    if (body.startDate !== undefined) project.startDate = String(body.startDate).trim()
    if (body.contactDetails !== undefined) project.contactDetails = body.contactDetails.trim()
    if (body.status) project.status = persistProjectStatus(body.status)
    if (Array.isArray(body.projectRemarks)) {
      project.projectRemarks = body.projectRemarks
        .filter((item: any) => item && String(item.remark || '').trim())
        .map((item: any) => ({
          ...(item._id ? { _id: item._id } : {}),
          date: item.date || getTodayKolkata(),
          remark: String(item.remark).trim(),
          createdBy: item.createdBy || user._id.toString()
        }))
      project.markModified('projectRemarks')
    }

    if (body.newRemark) {
      const today = getTodayKolkata()
      project.projectRemarks.push({
        date: today,
        remark: body.newRemark.trim(),
        createdBy: user._id.toString()
      })
    }

    project.updatedAt = new Date()
    await project.save()

    // Tasks, daily entries and flags store a copy of the project name.
    if (project.projectName !== previousProjectName) {
      const projectId = project._id.toString()
      const projectName = project.projectName
      await Promise.all([
        Task.updateMany({ projectId }, { $set: { projectName } }),
        DailyEntry.updateMany({ projectId }, { $set: { projectName } }),
        Flag.updateMany({ projectId }, { $set: { projectName } })
      ])
    }

    return NextResponse.json(serializeProject(project))
  } catch (error: any) {
    console.error('Project PUT API error:', error)
    return NextResponse.json({ error: 'Failed to update project' }, { status: 500 })
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (user.role !== 'Director') {
      return NextResponse.json({ error: 'Forbidden: Only Director can delete projects' }, { status: 403 })
    }

    await connectToDatabase()
    const project = await Project.findByIdAndDelete(params.id)
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    // Remove everything employees could still see for this project.
    const projectId = project._id.toString()
    const projectTasks = await Task.find({ projectId }).select('_id')
    const taskIds = projectTasks.map(task => task._id.toString())

    await Promise.all([
      Employee.updateMany({ assignedProjects: projectId }, { $pull: { assignedProjects: projectId } }),
      Task.deleteMany({ projectId }),
      DailyEntry.deleteMany({ projectId }),
      Flag.deleteMany({ $or: [{ projectId }, { taskId: { $in: taskIds } }] }),
      Notification.deleteMany({ $or: [{ projectId }, { taskId: { $in: taskIds } }] }),
      ...(taskIds.length > 0
        ? [
            Reminder.deleteMany({ taskId: { $in: taskIds } }),
            TaskHistory.deleteMany({ taskId: { $in: taskIds } }),
            TaskAssignmentHistory.deleteMany({ taskId: { $in: taskIds } }),
            PrivateRating.deleteMany({ taskId: { $in: taskIds } })
          ]
        : [])
    ])

    return NextResponse.json({ success: true, message: 'Project deleted successfully' })
  } catch (error: any) {
    console.error('Project DELETE API error:', error)
    return NextResponse.json({ error: 'Failed to delete project' }, { status: 500 })
  }
}
