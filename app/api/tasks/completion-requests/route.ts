import { NextRequest, NextResponse } from 'next/server'
import dbConnect from '../../../../lib/mongodb'
import Task from '../../../../models/Task'
import { getAuthUser } from '../../../../lib/auth'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await dbConnect()
    
    // Get query parameter for filtering
    const { searchParams } = new URL(request.url)
    const statusFilter = searchParams.get('status') // 'all', 'Pending', 'Approved', 'Rejected'
    
    // Build query based on filter and role scope
    const query: any = {}
    
    if (statusFilter && statusFilter !== 'all') {
      query.completionRequestStatus = statusFilter
    } else {
      // If 'all', get all tasks that have a completionRequestStatus (not null/undefined)
      query.completionRequestStatus = { $exists: true, $ne: null }
    }

    if (user.role === 'Employee') {
      query.assignedEmployeeIds = user._id.toString()
    } else if (user.role === 'Project Head') {
      const allowedEmps = user.assignedEmployees || []
      const allowedProjs = user.assignedProjects || []
      query.$or = [
        { assignedEmployeeIds: { $in: allowedEmps } },
        { projectId: { $in: allowedProjs } },
        { projectHeadId: user._id.toString() }
      ]
    }
    
    // Get all tasks with completion requests (based on filter)
    const tasks = await Task.find(query).sort({ completionRequestDate: -1 })
    
    const normalizedTasks = tasks.map(task => {
      const taskObj = task.toObject()
      return {
        ...taskObj,
        id: taskObj._id.toString(),
        comments: (Array.isArray((taskObj as any).comments) ? (taskObj as any).comments : []).map((comment: any) => ({
          ...comment,
          id: comment.id || comment._id
        }))
      }
    })
    
    return NextResponse.json(normalizedTasks)
  } catch (error) {
    console.error('Error fetching completion requests:', error)
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}

