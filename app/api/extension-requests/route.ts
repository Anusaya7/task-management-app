import { NextResponse } from 'next/server'
import dbConnect from '../../../lib/mongodb'
import Task from '../../../models/Task'
import { getAuthUser } from '../../../lib/auth'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await dbConnect()

    const query: Record<string, unknown> = {
      newDeadlineProposal: { $exists: true, $ne: null },
      extensionRequestStatus: 'Pending'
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

    const extensionRequests = await Task.find(query).sort({ extensionRequestDate: -1 })
    
    // Normalize the data structure
    const normalizedRequests = extensionRequests.map(task => {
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
    
    return NextResponse.json(normalizedRequests)
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}
