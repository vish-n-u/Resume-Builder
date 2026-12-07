import jwt from 'jsonwebtoken'

// The shared guest account (guest@gmail.com) was retired on 7 Dec 2026: everyone used one account,
// so guests could see each other's resumes. Old guest sessions are turned away here.
export const RETIRED_GUEST_ID = process.env.RETIRED_GUEST_USER_ID || '692202d60c58f0993d84dca5'
export const RETIRED_GUEST_EMAIL = 'guest@gmail.com'

const protect = async (req, res, next) => {
    const token = req.headers.authorization;
    if(!token){
        return res.status(401).json({ message: 'Unauthorized' });
    }
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET)
        if (decoded.userId === RETIRED_GUEST_ID) {
            return res.status(401).json({ message: 'Guest access has ended. Please sign up, it\'s free.', code: 'GUEST_RETIRED' });
        }
        req.userId = decoded.userId;
        next();
    } catch (error) {
        return res.status(401).json({ message: 'Unauthorized' });
    }
}

export default protect;