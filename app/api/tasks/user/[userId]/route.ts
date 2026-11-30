import { NextRequest, NextResponse } from 'next/server'
import dbConnect from '../../../../../lib/mongodb'
import Task from '../../../../../models/Task'
import { getAuthUser } from '../../../../../lib/auth'

export async function GET(
  request: NextRequest,
  { params }: { params: { userId: string } }
) {
  try {
    const user = await getAuthUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await dbConnect()

    const requestedUserId = params.userId
    let tasks
    if (user.role === 'Employee') {
      if (requestedUserId !== user._id.toString()) {
        return NextResponse.json({ error: 'Forbidden: You can only view your own tasks' }, { status: 403 })
      }
      tasks = await Task.find({
        $or: [
          { assignedToId: user._id.toString() },
          { assignedEmployeeIds: user._id.toString() },
          { assignedById: user._id.toString() }
        ]
      }).sort({ createdAt: -1 })
    } else if (user.role === 'Project Head') {
      const allowedEmps = user.assignedEmployees || []
      const allowedProjs = user.assignedProjects || []
      if (requestedUserId !== user._id.toString() && !allowedEmps.includes(requestedUserId)) {
        return NextResponse.json({ error: 'Forbidden: User outside assigned scope' }, { status: 403 })
      }
      tasks = await Task.find({
        $and: [
          {
            $or: [
              { assignedEmployeeIds: { $in: [...allowedEmps, user._id.toString()] } },
              { projectId: { $in: allowedProjs } },
              { projectHeadId: user._id.toString() }
            ]
          },
          {
            $or: [
              { assignedToId: requestedUserId },
              { assignedEmployeeIds: requestedUserId },
              { assignedById: requestedUserId }
            ]
          }
        ]
      }).sort({ createdAt: -1 })
    } else {
      tasks = await Task.find({
        $or: [
          { assignedToId: requestedUserId },
          { assignedEmployeeIds: requestedUserId },
          { assignedById: requestedUserId }
        ]
      }).sort({ createdAt: -1 })
    }

    // Normalize the data structure
    const normalizedTasks = tasks.map(task => {
      const taskObj = task.toObject()
      return {
        ...taskObj,
        id: taskObj._id,
        comments: Array.isArray((taskObj as any).comments) ? (taskObj as any).comments.map((comment: any) => ({
          ...comment,
          id: comment._id || comment.id
        })) : []
      }
    })

    return NextResponse.json(normalizedTasks)
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}
