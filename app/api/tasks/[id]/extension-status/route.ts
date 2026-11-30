import { NextRequest, NextResponse } from 'next/server'
import dbConnect from '../../../../../lib/mongodb'
import Task from '../../../../../models/Task'
import { getAuthUser } from '../../../../../lib/auth'

export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getAuthUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    if (user.role === 'Employee') {
      return NextResponse.json({ error: 'Forbidden: Employees cannot update extension status' }, { status: 403 })
    }

    await dbConnect()

    const existingTask = await Task.findById(params.id)
    if (!existingTask) {
      return NextResponse.json({ message: 'Task not found' }, { status: 404 })
    }
    if (user.role === 'Project Head') {
      const allowedEmps = user.assignedEmployees || []
      const allowedProjs = user.assignedProjects || []
      const isAllowed =
        (existingTask.assignedEmployeeIds || []).some(id => allowedEmps.includes(id)) ||
        allowedProjs.includes(existingTask.projectId) ||
        existingTask.projectHeadId === user._id.toString()
      if (!isAllowed) {
        return NextResponse.json({ error: 'Forbidden: Task outside assigned scope' }, { status: 403 })
      }
    }

    const { status, responseComment } = await request.json()

    const updatedTask = await Task.findByIdAndUpdate(
      params.id,
      {
        extensionRequestStatus: status,
        extensionResponseDate: new Date(),
        extensionResponseBy: `${user.firstName} ${user.lastName}`.trim(),
        extensionResponseComment: responseComment
      },
      { new: true }
    )
    
    if (!updatedTask) {
      return NextResponse.json({ message: 'Task not found' }, { status: 404 })
    }
    
    // Normalize the response
    const taskObj = updatedTask.toObject()
    const normalizedTask = {
      ...taskObj,
      id: taskObj._id,
      comments: Array.isArray((taskObj as any).comments) ? (taskObj as any).comments.map((comment: any) => ({
        ...comment,
        id: comment._id || comment.id
      })) : []
    }
    
    return NextResponse.json(normalizedTask)
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 400 }
    )
  }
}
